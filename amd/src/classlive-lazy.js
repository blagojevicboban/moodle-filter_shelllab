// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

/**
 * The class view and Follow the teacher of ShellLab (the same as in CodeLab and Algorithm):
 * - a student's own copy of an exercise is kept on the server (the teacher sees it, the student can continue on another
 *   device), and Restore original brings back the starting state and removes the copy;
 * - the teacher's Class view lists the copies of the students, shows one large, and can hide the names;
 * - the teacher broadcasts the exercise live (at most once a second while it changes) and the students are offered to
 *   follow it: never automatic, the workspace is then locked and shows the teacher's work; Take a copy keeps it and
 *   Stop following brings back the student's own work. Short web service calls and polling, so it works on every host.
 *
 * The lab gives an adapter: {root, editable, original, getState(), setState(json), onChange(callback),
 * mount(element, json), getExtra(), setExtra(text)}; the state is a JSON text, the extra (optional) a small text with the
 * place of a run.
 *
 * @module     filter_shelllab/classlive-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import Ajax from 'core/ajax';
import {getStrings} from 'core/str';

/** Milliseconds between the polls of a student: looking for a broadcast, following one; and after failures. */
export const POLL = 5000;
export const FOLLOW_POLL = 1500;
export const BACKOFF = [5000, 10000, 30000];

/** Milliseconds between the sends of the teacher while the work changes, and the least between two sends. */
export const SEND = 1000;
export const MIN_GAP = 250;

/** Milliseconds a student's change waits before it is saved, and seconds between refreshes of the class view. */
export const SAVE_DELAY = 2000;
export const REFRESH_SECONDS = 10;

const KEYS = ['classclose', 'classcount', 'classempty', 'classerror', 'classhide', 'classloading', 'classnotstarted',
    'classnote', 'classstudent', 'classtitle', 'classview', 'livebadge', 'livebroadcast', 'livebroadcaststop', 'liveended',
    'livefollow', 'livefollowers', 'livefollowing', 'liveoffer', 'livereconnecting', 'livestop', 'livetakecopy',
    'restoreoriginal'];
let strings = null;

/**
 * The strings of the module.
 *
 * @returns {Promise<Object<string, string>>}
 */
const loadStrings = async() => {
    if (!strings) {
        const values = await getStrings(KEYS.map((key) => ({key, component: 'filter_shelllab'})));
        strings = Object.fromEntries(KEYS.map((key, i) => [key, values[i]]));
    }
    return strings;
};

/**
 * Call a web service of the filter.
 *
 * @param {string} name without the prefix filter_shelllab_
 * @param {Object} args
 * @returns {Promise<Object>}
 */
const call = (name, args) => Ajax.call([{methodname: `filter_shelllab_${name}`, args}])[0];

/**
 * The delay of the next poll of a student after failures in a row.
 *
 * @param {number} failures
 * @param {boolean} following
 * @returns {number} milliseconds
 */
export const nextDelay = (failures, following) => {
    if (failures > 0) {
        return BACKOFF[Math.min(failures, BACKOFF.length) - 1];
    }
    return following ? FOLLOW_POLL : POLL;
};

/**
 * A key that tells the exercise apart on the page, the same for the teacher and the students (a hash of its start).
 *
 * @param {string} text the starting state of the exercise
 * @returns {string}
 */
export const workKey = (text) => {
    let h = 7;
    for (let i = 0; i < text.length; i++) {
        h = (h * 31 + text.charCodeAt(i)) % 4294967296;
    }
    return `l${h.toString(16)}`;
};

/**
 * The time of a copy as the class view shows it (hours and minutes, or the date when it is older than a day).
 *
 * @param {number} seconds Unix time
 * @param {number} [now] Unix time now
 * @returns {string}
 */
export const timeText = (seconds, now = Date.now() / 1000) => {
    const d = new Date(seconds * 1000);
    const two = (n) => String(n).padStart(2, '0');
    return now - seconds < 86400 ? `${two(d.getHours())}:${two(d.getMinutes())}` : `${d.getDate()}.${d.getMonth() + 1}.`;
};

/**
 * Make an element.
 *
 * @param {string} tag
 * @param {Object} attrs
 * @param {...(Node|string)} children
 * @returns {HTMLElement}
 */
const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => {
        if (k.startsWith('on')) {
            node.addEventListener(k.slice(2), v);
        } else if (v === true) {
            node.setAttribute(k, '');
        } else if (v !== false && v !== null && v !== undefined) {
            node.setAttribute(k, v);
        }
    });
    node.append(...children);
    return node;
};

/**
 * A button of the bar.
 *
 * @param {string} label
 * @param {Function} action
 * @param {string} [kind] Bootstrap button kind
 * @returns {HTMLButtonElement}
 */
const button = (label, action, kind = 'secondary') => el('button', {type: 'button', 'class': `btn btn-${kind} btn-sm`,
    onclick: action}, label);

/**
 * The students' own copy: saved after a pause, loaded when the page opens, and Restore original.
 *
 * @param {Object} args
 * @param {HTMLElement} args.bar
 * @param {Object} args.adapter
 * @param {Object} args.s strings
 * @param {number} args.contextid
 * @param {string} args.workkey
 * @param {function(): boolean} args.paused true while the student follows the teacher
 * @param {boolean} args.keep whether the copy is kept on the server (not for a teacher: only Restore original)
 */
const keepCopy = async({bar, adapter, s, contextid, workkey, paused, keep}) => {
    let timer = null;
    let quiet = false;
    const save = async(remove = false) => {
        if (!keep) {
            return;
        }
        const state = adapter.getState();
        try {
            await call('save_work', {contextid, workkey, state: remove || state === adapter.original ? '' : state});
        } catch (e) {
            // The copy stays in the page; the next change tries again.
        }
    };
    adapter.onChange(() => {
        if (quiet || paused()) {
            return;
        }
        clearTimeout(timer);
        timer = setTimeout(save, SAVE_DELAY);
    });
    bar.append(button(s.restoreoriginal, () => {
        clearTimeout(timer);
        quiet = true;
        adapter.setState(adapter.original);
        quiet = false;
        save(true);
    }));
    if (!keep) {
        return;
    }
    try {
        const mine = await call('get_my_work', {contextid, workkey});
        if (mine.state && mine.state !== adapter.getState()) {
            quiet = true;
            adapter.setState(mine.state);
            quiet = false;
        }
    } catch (e) {
        // No copy to continue from.
    }
};

/**
 * The teacher's class view: a dialog with the copies of the students, one shown large.
 *
 * @param {Object} args
 * @param {HTMLElement} args.bar
 * @param {Object} args.adapter
 * @param {Object} args.s strings
 * @param {number} args.contextid
 * @param {string} args.workkey
 */
const classView = ({bar, adapter, s, contextid, workkey}) => {
    bar.append(button(s.classview, () => {
        let hidden = false;
        try {
            hidden = window.localStorage.getItem('filter_shelllab_classnames') === 'hidden';
        } catch (e) {
            hidden = false;
        }
        let copies = [];
        let notstarted = [];
        let chosen = 0;
        let shown = '';
        let timer = null;
        const status = el('span', {role: 'status', 'class': 'filter_shelllab-cls-status'}, s.classloading);
        const list = el('div', {'class': 'filter_shelllab-cls-list'});
        const large = el('div', {'class': 'filter_shelllab-cls-large'});
        const missing = el('p', {'class': 'filter_shelllab-cls-missing'});
        const names = el('input', {type: 'checkbox', id: 'filter_shelllab-cls-names', checked: hidden, onchange: () => {
            hidden = names.checked;
            try {
                window.localStorage.setItem('filter_shelllab_classnames', hidden ? 'hidden' : 'shown');
            } catch (e) {
                // The choice then only lasts while the view is open.
            }
            draw();
        }});
        const dialog = el('dialog', {'class': 'filter_shelllab-cls', 'aria-label': s.classtitle},
            el('div', {'class': 'filter_shelllab-cls-head'}, el('strong', {}, s.classtitle), status,
                el('label', {'for': 'filter_shelllab-cls-names'}, names, ' ', s.classhide),
                el('span', {'class': 'filter_shelllab-cls-note'}, s.classnote),
                button(s.classclose, () => dialog.close())),
            el('div', {'class': 'filter_shelllab-cls-body'}, el('div', {}, list, missing), large));
        const label = (copy, i) => (hidden ? s.classstudent.replace('{$a}', String(i + 1)) : copy.fullname);
        const draw = () => {
            list.replaceChildren(...(copies.length ? copies.map((copy, i) => el('button', {type: 'button',
                'class': 'filter_shelllab-cls-card' + (copy.userid === chosen ? ' active' : ''),
                'aria-pressed': String(copy.userid === chosen), onclick: () => {
                    chosen = copy.userid;
                    draw();
                }}, el('strong', {}, label(copy, i)), el('span', {}, timeText(copy.timemodified))))
                : [el('p', {'class': 'filter_shelllab-cls-empty'}, s.classempty)]));
            const copy = copies.find((c) => c.userid === chosen);
            const key = copy ? `${copy.userid}:${copy.timemodified}:${copy.state.length}` : '';
            if (key !== shown) {
                shown = key;
                large.replaceChildren();
                if (copy) {
                    try {
                        adapter.mount(large, copy.state);
                    } catch (e) {
                        large.textContent = s.classerror;
                    }
                }
            }
            missing.textContent = notstarted.length && !hidden
                ? s.classnotstarted.replace('{$a}', notstarted.map((u) => u.fullname).join(', ')) : '';
        };
        const refresh = async() => {
            try {
                const result = await call('get_class_work', {contextid, workkey});
                copies = result.copies;
                notstarted = result.notstarted || [];
                if (!copies.some((c) => c.userid === chosen)) {
                    chosen = copies.length ? copies[0].userid : 0;
                }
                status.textContent = s.classcount.replace('{$a}', String(copies.length));
                draw();
            } catch (e) {
                status.textContent = s.classerror;
            }
            if (dialog.open) {
                timer = setTimeout(refresh, REFRESH_SECONDS * 1000);
            }
        };
        dialog.addEventListener('close', () => {
            clearTimeout(timer);
            dialog.remove();
        });
        document.body.append(dialog);
        dialog.showModal();
        refresh();
    }));
};

/**
 * The teacher's button Broadcast live and the badge with the followers.
 *
 * @param {Object} args
 * @param {HTMLElement} args.bar
 * @param {Object} args.adapter
 * @param {Object} args.s strings
 * @param {number} args.contextid
 * @param {string} args.workkey
 */
const broadcaster = ({bar, adapter, s, contextid, workkey}) => {
    const toggle = el('button', {type: 'button', 'class': 'btn btn-secondary btn-sm', 'aria-pressed': 'false'},
        s.livebroadcast);
    const badge = el('span', {'class': 'filter_shelllab-live-badge', role: 'status', hidden: true});
    bar.append(toggle, badge);
    let on = false;
    let sent = '';
    let timer = null;
    let last = 0;
    const send = async(force = false) => {
        if (!on || (!force && Date.now() - last < MIN_GAP)) {
            return;
        }
        const args = {state: adapter.getState(), extra: adapter.getExtra ? adapter.getExtra() : ''};
        const key = JSON.stringify(args);
        if (!force && key === sent) {
            return;
        }
        sent = key;
        last = Date.now();
        try {
            const result = await call('live_publish', {contextid, workkey, ...args, ended: false});
            badge.textContent = `${s.livebadge} · ${s.livefollowers.replace('{$a}', String(result.followers))}`;
        } catch (e) {
            sent = '';
        }
    };
    adapter.onChange(() => send());
    const end = () => {
        const args = {contextid, workkey, state: '', extra: '', ended: true};
        // Leaving the page: the end is sent with the page going away (sendBeacon), so followers stop at once.
        const url = `${M.cfg.wwwroot}/lib/ajax/service.php?sesskey=${M.cfg.sesskey}&info=filter_shelllab_live_publish`;
        const body = JSON.stringify([{index: 0, methodname: 'filter_shelllab_live_publish', args}]);
        if (!navigator.sendBeacon?.(url, new Blob([body], {type: 'application/json'}))) {
            call('live_publish', args).catch(() => null);
        }
    };
    toggle.addEventListener('click', () => {
        on = !on;
        toggle.setAttribute('aria-pressed', String(on));
        toggle.textContent = on ? s.livebroadcaststop : s.livebroadcast;
        toggle.classList.toggle('btn-danger', on);
        badge.hidden = !on;
        if (on) {
            badge.textContent = s.livebadge;
            sent = '';
            send(true);
            timer = setInterval(() => send(), SEND);
        } else {
            clearInterval(timer);
            end();
        }
    });
    window.addEventListener('pagehide', () => {
        if (on) {
            end();
        }
    });
};

/**
 * The students' side: polling for a broadcast of the exercise, the offer to follow it, and following.
 *
 * @param {Object} args
 * @param {HTMLElement} args.bar
 * @param {Object} args.adapter
 * @param {Object} args.s strings
 * @param {number} args.contextid
 * @param {string} args.workkey
 * @param {Object} args.mode {following: boolean}, shared with the own copy so it is not saved while following
 */
const follower = ({bar, adapter, s, contextid, workkey, mode}) => {
    const box = el('div', {'class': 'filter_shelllab-live-bar alert alert-info py-1 px-2 mb-1', role: 'status', hidden: true});
    const text = el('span');
    const state = {seq: 0, own: '', failures: 0, teacher: '', timer: null};
    const followButton = button(s.livefollow, () => follow(), 'primary');
    const copyButton = button(s.livetakecopy, () => stop(true), 'primary');
    const stopButton = button(s.livestop, () => stop(false), 'primary');
    box.append(text, followButton, copyButton, stopButton);
    bar.after(box);
    const show = (live) => {
        box.hidden = !live && !mode.following;
        followButton.hidden = mode.following;
        copyButton.hidden = !mode.following || !adapter.editable;
        stopButton.hidden = !mode.following;
        text.textContent = mode.following ? s.livefollowing.replace('{$a}', state.teacher)
            : s.liveoffer.replace('{$a}', state.teacher);
    };
    const schedule = (delay) => {
        clearTimeout(state.timer);
        state.timer = setTimeout(poll, delay);
    };
    const follow = () => {
        state.own = adapter.getState();
        mode.following = true;
        adapter.root.inert = true;
        state.seq = 0;
        show(true);
        schedule(0);
    };
    const stop = (keep) => {
        mode.following = false;
        adapter.root.inert = false;
        if (!keep) {
            adapter.setState(state.own);
        }
        state.seq = 0;
        show(false);
        schedule(nextDelay(0, false));
    };
    const ended = () => {
        const was = mode.following;
        if (!was) {
            box.hidden = true;
            return;
        }
        stop(false);
        text.textContent = s.liveended;
        [followButton, copyButton, stopButton].forEach((b) => {
            b.hidden = true;
        });
        box.hidden = false;
        setTimeout(() => {
            box.hidden = true;
        }, POLL);
    };
    const apply = (result) => {
        if (!mode.following) {
            return;
        }
        state.seq = result.seq;
        adapter.setState(result.state);
        if (adapter.setExtra) {
            adapter.setExtra(result.extra);
        }
    };
    const poll = async() => {
        if (document.hidden) {
            schedule(POLL);
            return;
        }
        try {
            const result = await call('live_get', {contextid, workkey, since: mode.following ? state.seq : 0,
                following: mode.following});
            state.failures = 0;
            if (!result.live) {
                ended();
            } else {
                if (!result.unchanged) {
                    state.teacher = result.teacher;
                    apply(result);
                }
                show(true);
            }
        } catch (e) {
            state.failures++;
            if (!box.hidden) {
                text.textContent = s.livereconnecting;
            }
        }
        schedule(nextDelay(state.failures, mode.following));
    };
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            schedule(0);
        }
    });
    schedule(POLL);
};

/**
 * Add what the page allows to one exercise: the bar with the buttons, and follow the teacher.
 *
 * @param {Object} args
 * @param {Object} args.adapter the exercise as described above
 * @param {Object} args.work {contextid, share, view, broadcast, follow} from the filter
 */
export const attach = async({adapter, work}) => {
    if (!work || !work.contextid || !(work.share || work.view || work.broadcast || work.follow)) {
        return;
    }
    const s = await loadStrings();
    const key = workKey(adapter.original);
    const bar = el('div', {'class': 'filter_shelllab-live'});
    adapter.root.before(bar);
    const mode = {following: false};
    const args = {bar, adapter, s, contextid: work.contextid, workkey: key};
    if (work.view) {
        classView(args);
    }
    if (work.broadcast) {
        broadcaster(args);
    }
    if ((work.share || work.broadcast) && adapter.editable) {
        await keepCopy({...args, paused: () => mode.following, keep: work.share && !work.broadcast});
    }
    if (work.follow) {
        follower({...args, mode});
    }
    bar.hidden = !bar.children.length;
};
