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
 * ShellLab widget: the terminal on top of the engine, with the file tree, the editor of nano and the Check button.
 *
 * @module     filter_shelllab/viewer-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import Templates from 'core/templates';
import Notification from 'core/notification';
import {getStrings} from 'core/str';
import {buildShell, normalise, parseConfig} from './config-lazy';
import {buildSnapshot} from './snapshot-lazy';
import {INTERRUPT} from './engine/shell-lazy';
import {CHECK_KEYS, checklist} from './checklist-lazy';
import {SYNOPSIS} from './engine/builtins_users-lazy';
import {Terminal} from './ui/terminal-lazy';
import {FileTree} from './ui/fs_explorer-lazy';
import {GitGraph} from './ui/git_graph-lazy';
import {RemotePanel} from './ui/remote_panel-lazy';
import {openEditor} from './ui/editor-lazy';
import {complete} from './ui/complete-lazy';
import {fullscreenButton} from './fullscreen-lazy';
import {themeButton} from './theme-lazy';
import {attach, workKey} from './classlive-lazy';

const COMPONENT = 'filter_shelllab';
const PANELS = '[data-region="files"], [data-region="graph"], [data-region="remote"], [data-key]';
const MESSAGE_KEYS = ['invalidconfig', 'msg_steps', 'msg_output', 'msg_depth', 'msg_quota', 'msg_git_editor', 'msg_sudo_shell',
    'msg_history_clear', 'msg_nested_shell', 'msg_editor_usage', 'msg_editor_terminal', 'man_name', 'man_synopsis',
    'help_intro', 'editor_readonly', 'editor_saved', 'editor_unsaved', 'editor_yaml_problem', 'term_search',
    'term_search_failed', 'tree_denied', 'tree_more', 'files', 'gitgraph', 'gitgraph_empty', 'gitgraph_aria', 'remote',
    'remote_protected', 'remote_issues', 'remote_prs', 'remote_runs', 'remote_none', 'remote_approved', 'checkfailed',
    'checkpassed', 'fullscreen', 'exitfullscreen', 'toggletheme', 'theme_light', 'theme_dark', 'theme_contrast', ...CHECK_KEYS,
    ...Object.keys(SYNOPSIS).map((n) => `man_${n}`)];
let idCounter = 0;

/**
 * Load the strings used at run time.
 *
 * @param {string[]} [extra] more keys (the texts of a preset)
 * @returns {Promise<Object>}
 */
const loadStrings = async(extra = []) => {
    const keys = [...MESSAGE_KEYS, ...extra];
    const values = await getStrings(keys.map((key) => ({key, component: COMPONENT})));
    const result = {};
    keys.forEach((key, i) => {
        result[key] = values[i];
    });
    return result;
};

/**
 * Put a value into a Moodle string ({$a}).
 *
 * @param {string} text
 * @param {*} a
 * @returns {string}
 */
const fill = (text, a) => String(text).replace(/\{\$a\}/g, () => String(a));

/**
 * The prompt of the shell, like the default prompt of Ubuntu.
 *
 * @param {Object} sh
 * @returns {string}
 */
const promptOf = (sh) => {
    if (sh.session) {
        return sh.session.prompt;
    }
    const home = sh.env.HOME;
    let dir = sh.cwd;
    if (sh.cwd === home) {
        dir = '~';
    } else if (sh.cwd.startsWith(`${home}/`)) {
        dir = `~${sh.cwd.slice(home.length)}`;
    }
    return `${sh.user}@${sh.hostname}:${dir}${sh.user === 'root' ? '#' : '$'} `;
};

/**
 * Mount a widget into an element.
 *
 * @param {HTMLElement} element the host element; its content is replaced
 * @param {Object} config shelllab-v1 scenario
 * @param {Object} [options]
 * @param {boolean} [options.readOnly=false] no typing (review of a quiz attempt)
 * @param {Function} [options.onChange] called with the snapshot after every command line and every saved edit
 * @param {string[]} [options.replay] command lines to run first (a saved attempt)
 * @param {Array<Object>} [options.edits] saved edits of nano to apply during the replay ({line, path, content, uid})
 * @returns {Promise<Object>} {run(line), snapshot(), reset(), shell()}
 */
export const mount = async(element, config, options = {}) => {
    const cfg = normalise(config);
    const presetKeys = cfg.preset ? [`preset_${cfg.preset}_title`, `preset_${cfg.preset}_task`] : [];
    const strings = await loadStrings(presetKeys);
    const t = (key, a) => fill(strings[key] ?? key, a);
    const uid = `shelllab-${++idCounter}`;
    const readOnly = !!options.readOnly;
    const {html, js} = await Templates.renderForPromise('filter_shelllab/viewer', {
        uid,
        readonly: readOnly,
        title: cfg.preset ? t(presetKeys[0]) : '',
        task: cfg.preset ? t(presetKeys[1]) : '',
        checkable: cfg.assertions.length > 0,
        filetree: cfg.ui.showFileTree,
        gitgraph: cfg.ui.showGitGraph,
        remote: cfg.ui.showRemote,
    });
    Templates.replaceNodeContents(element, html, js);
    const root = element.querySelector('[data-region="shelllab"]');
    const editorHost = root.querySelector('[data-region="editor-host"]');
    const checklistHost = root.querySelector('[data-region="checklist"]');
    const filesEl = root.querySelector('[data-region="files"]');
    const graphEl = root.querySelector('[data-region="graph"]');
    const remoteEl = root.querySelector('[data-region="remote"]');
    root.querySelector('.shelllab-toolbar').append(themeButton({root, label: t('toggletheme'),
        names: {'vs': t('theme_light'), 'vs-dark': t('theme_dark'), 'hc-black': t('theme_contrast')},
        className: 'btn btn-secondary btn-sm'}), fullscreenButton({root, label: t('fullscreen'),
        exitLabel: t('exitfullscreen'), className: 'btn btn-secondary btn-sm'}));
    let sh;
    let pending = '';
    let editing = false;
    const listeners = [];
    const changed = () => {
        if (options.onChange) {
            options.onChange(buildSnapshot(sh));
        }
        listeners.forEach((callback) => callback());
    };
    const tree = filesEl ? new FileTree(filesEl, {t}) : null;
    const graph = graphEl ? new GitGraph(graphEl, {t, visible: cfg.ui.showGitGraph}) : null;
    const remotePanel = remoteEl ? new RemotePanel(remoteEl, {visible: cfg.ui.showRemote}) : null;
    const term = new Terminal(root, {
        t,
        onLine: (line) => run(line),
        complete: (line, cursor) => complete(sh, line, cursor),
        onInterrupt: () => {
            pending = '';
            if (sh.session) {
                sh.run(INTERRUPT);
                changed();
            }
            term.setPrompt(promptOf(sh));
        },
    });
    const refresh = () => {
        term.setPrompt(pending ? '> ' : promptOf(sh));
        if (tree) {
            tree.refresh(sh);
        }
        if (graph) {
            graph.refresh(sh);
        }
        if (remotePanel) {
            remotePanel.refresh(sh).catch(Notification.exception);
        }
    };
    const edit = (request) => {
        editing = true;
        openEditor(editorHost, request, {
            t,
            save: (path, content, editUid) => {
                const error = sh.saveEdit(path, content, editUid);
                if (!error) {
                    refresh();
                    changed();
                }
                return error;
            },
            onClose: () => {
                editing = false;
                term.focus();
            },
        }).catch(Notification.exception);
    };
    /**
     * Run one entered line (or the next line of an unfinished command).
     *
     * @param {string} line
     * @param {boolean} [replaying=false] a saved line: do not open the editor
     * @returns {Object} the result of the shell
     */
    const run = (line, replaying = false) => {
        const source = pending ? `${pending}\n${line}` : line;
        const answer = !!sh.session;
        term.echo(pending ? '> ' : promptOf(sh), line);
        if (!replaying && !answer) {
            term.remember(line);
        }
        const r = sh.run(source);
        if (r.incomplete) {
            pending = source;
            refresh();
            return r;
        }
        pending = '';
        if (r.clear) {
            term.clear();
        }
        for (const chunk of r.chunks) {
            term.write(chunk.text, chunk.fd);
        }
        refresh();
        if (r.edit && !replaying && !readOnly) {
            edit(r.edit);
        }
        if (!replaying && (answer || source.trim() !== '')) {
            changed();
        }
        return r;
    };
    const reset = () => {
        sh = buildShell(cfg, {t, tty: true, interactive: true});
        pending = '';
        term.clear();
        checklistHost.hidden = true;
        checklistHost.replaceChildren();
        refresh();
    };
    const showChecklist = async() => {
        const context = checklist(buildSnapshot(sh), cfg.assertions, t);
        const out = await Templates.renderForPromise('filter_shelllab/checklist', context);
        Templates.replaceNodeContents(checklistHost, out.html, out.js);
        checklistHost.hidden = false;
    };
    reset();
    // A saved attempt: the lines again, with the saved edits of nano after the line that opened the editor.
    const replayAll = (lines, edits) => {
        const applied = new Set();
        const applyEdits = () => {
            edits.forEach((e, i) => {
                if (!applied.has(i) && e && e.line === sh.history.length && typeof e.path === 'string' &&
                        typeof e.content === 'string') {
                    applied.add(i);
                    sh.saveEdit(e.path, e.content, e.uid === 0 ? 0 : null);
                }
            });
        };
        for (const line of lines) {
            run(line, true);
            applyEdits();
        }
    };
    replayAll(options.replay || [], Array.isArray(options.edits) ? options.edits : []);
    refresh();
    root.addEventListener('click', (e) => {
        const button = e.target.closest('[data-action]');
        const action = button ? button.dataset.action : null;
        if (action === 'reset') {
            reset();
            changed();
            term.focus();
        } else if (action === 'check') {
            showChecklist().catch(Notification.exception);
        } else if (action === 'files' && filesEl) {
            filesEl.hidden = !filesEl.hidden;
            button.setAttribute('aria-pressed', filesEl.hidden ? 'false' : 'true');
        } else if (action === 'remote' && remotePanel) {
            const on = remotePanel.toggle(sh);
            button.setAttribute('aria-pressed', on ? 'true' : 'false');
        } else if (action === 'graph' && graph) {
            const on = graph.toggle(sh);
            button.setAttribute('aria-pressed', on ? 'true' : 'false');
        } else if (!button && !editing && !e.target.closest(PANELS) && window.getSelection().toString() === '') {
            term.focus();
        }
    });
    // The work for the class view and follow the teacher: the command lines and the saved edits of nano.
    const key = workKey(JSON.stringify(cfg));
    const workState = () => JSON.stringify({k: key, h: sh.history.slice(), e: sh.edits.map((e) => Object.assign({}, e))});
    const loadState = (json) => {
        let data = null;
        try {
            data = JSON.parse(json);
        } catch (e) {
            data = null;
        }
        reset();
        if (data && Array.isArray(data.h)) {
            replayAll(data.h.filter((line) => typeof line === 'string'), Array.isArray(data.e) ? data.e : []);
            refresh();
        }
    };
    return {run: (line) => run(line), reset, snapshot: () => buildSnapshot(sh), shell: () => sh, key,
        work: {root, state: workState, load: loadState, onChange: (callback) => listeners.push(callback)}};
};

/**
 * Plain-text statement of a ShellLab exercise from its widget or preceding paragraph.
 *
 * @param {HTMLElement} element
 * @param {HTMLElement} root
 * @returns {string}
 */
const taskOf = (element, root) => {
    const taskEl = root.querySelector('.shelllab-task, [data-region="task"]');
    if (taskEl && taskEl.textContent.trim()) {
        return taskEl.textContent.trim().slice(0, 1500);
    }
    const before = element.previousElementSibling;
    return before && /^(P|H[1-6]|DIV)$/.test(before.tagName) && !before.querySelector('[data-shelllab]')
        ? before.textContent.trim().slice(0, 1500) : '';
};

/**
 * Mount the optional Lab Tutor character (local_labtutor) beside a ShellLab terminal.
 *
 * @param {HTMLElement} element
 * @param {Object} widget
 * @param {?Object} tutor
 */
const addTutor = async(element, widget, tutor) => {
    if (!tutor || !widget || !widget.work || !widget.work.root) {
        return;
    }
    const root = widget.work.root;
    const task = taskOf(element, root);
    try {
        const {mount: mountTutor} = await import('local_labtutor/avatar');
        await mountTutor(root, {
            contextid: tutor.contextid,
            kind: 'shelllab',
            name: tutor.name,
            ai: tutor.ai,
            openquiz: tutor.openquiz || '',
            speech: Boolean(tutor.speech),
            speechlang: tutor.speechlang || '',
            lang: () => 'Linux/Git',
            getTask: () => task,
            getWork: () => {
                const sh = widget.shell ? widget.shell() : null;
                const hist = sh && Array.isArray(sh.history) ? sh.history.slice(-30) : [];
                return hist.join('\n').slice(0, 4000);
            },
            getProblem: () => {
                const term = root.querySelector('.shelllab-term, .shelllab-output, [data-region="terminal"]');
                const text = term ? term.textContent.trim() : '';
                return text.length > 1000 ? text.slice(-1000) : text;
            },
            getOutcome: () => (root.querySelector('.alert-danger, .shelllab-err') ? 'error' : ''),
        });
    } catch (e) {
        // Optional companion plugin: without local_labtutor the terminal works as before.
    }
};

/**
 * Mount every embedded exercise on the page (elements with data-shelllab and the scenario in data-config).
 *
 * @param {Object} [work] the class view and follow the teacher: {contextid, share, view, broadcast, follow}
 * @param {?Object} [tutor] Lab Tutor config (local_labtutor), null when off
 */
export const init = (work = {}, tutor = null) => {
    document.querySelectorAll('[data-shelllab]:not([data-shelllab-ready])').forEach((element) => {
        element.dataset.shelllabReady = '1';
        const config = parseConfig(element.getAttribute('data-config'));
        if (!config) {
            loadStrings().then((strings) => {
                const notice = document.createElement('div');
                notice.className = 'alert alert-warning';
                notice.textContent = strings.invalidconfig;
                element.replaceChildren(notice);
                return notice;
            }).catch(Notification.exception);
            return;
        }
        mount(element, config).then((widget) => {
            addTutor(element, widget, tutor);
            if (work && work.contextid) {
                const original = JSON.stringify({k: widget.key, h: [], e: []});
                return attach({work, adapter: {
                    root: widget.work.root,
                    editable: true,
                    original,
                    getState: widget.work.state,
                    setState: widget.work.load,
                    onChange: widget.work.onChange,
                    mount: (host, json) => {
                        let data = {};
                        try {
                            data = JSON.parse(json);
                        } catch (e) {
                            data = {};
                        }
                        return mount(host, config, {readOnly: true, replay: Array.isArray(data.h) ? data.h : [],
                            edits: Array.isArray(data.e) ? data.e : []});
                    },
                }});
            }
            return null;
        }).catch(Notification.exception);
    });
};
