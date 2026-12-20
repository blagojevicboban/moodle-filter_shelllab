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
 * POSIX access control lists like Linux: how nodes keep them, inheritance, access checks and the text form.
 *
 * A node with an extended access ACL keeps it in node.acl = {group, users, groups}; the mask is the group class of
 * node.mode, as in the kernel, so chmod changes the mask. A directory with a default ACL keeps it in node.dacl =
 * {user, group, other, mask, users, groups} (mask null when there are no named entries). users and groups are lists
 * of [id, perm] sorted by id.
 *
 * @module     filter_shelllab/engine/acl-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-bitwise */

/** Entry tags with the values of libacl, so that sorting by tag gives the order of the text form. */
export const USER_OBJ = 1;
export const USER = 2;
export const GROUP_OBJ = 4;
export const GROUP = 8;
export const MASK = 16;
export const OTHER = 32;
/**
 * Sort entries like libacl: by tag, then by id.
 *
 * @param {Object[]} list
 * @returns {Object[]}
 */
export const sortEntries = (list) => list.sort((a, b) => (a.tag - b.tag) || ((a.id ?? -1) - (b.id ?? -1)));

/**
 * The access ACL of a node as a list of entries {tag, id, perm}.
 *
 * @param {Object} node
 * @returns {Object[]}
 */
export const accessEntries = (node) => {
    const m = node.mode;
    const list = [{tag: USER_OBJ, perm: (m >> 6) & 7}];
    if (node.acl) {
        list.push(...node.acl.users.map(([id, perm]) => ({tag: USER, id, perm})));
        list.push({tag: GROUP_OBJ, perm: node.acl.group});
        list.push(...node.acl.groups.map(([id, perm]) => ({tag: GROUP, id, perm})));
        list.push({tag: MASK, perm: (m >> 3) & 7});
    } else {
        list.push({tag: GROUP_OBJ, perm: (m >> 3) & 7});
    }
    list.push({tag: OTHER, perm: m & 7});
    return list;
};

/**
 * The default ACL of a node as a list of entries (empty when it has none).
 *
 * @param {Object} node
 * @returns {Object[]}
 */
export const defaultEntries = (node) => {
    const d = node.dacl;
    if (!d) {
        return [];
    }
    const list = [{tag: USER_OBJ, perm: d.user}];
    list.push(...d.users.map(([id, perm]) => ({tag: USER, id, perm})));
    list.push({tag: GROUP_OBJ, perm: d.group});
    list.push(...d.groups.map(([id, perm]) => ({tag: GROUP, id, perm})));
    if (d.mask !== null) {
        list.push({tag: MASK, perm: d.mask});
    }
    list.push({tag: OTHER, perm: d.other});
    return list;
};

/**
 * Find an entry.
 *
 * @param {Object[]} list
 * @param {number} tag
 * @param {number} [id]
 * @returns {Object|undefined}
 */
export const find = (list, tag, id) => list.find((e) => e.tag === tag && (id === undefined || e.id === id));

/**
 * As acl_equiv_mode(): does the ACL say more than the permission bits, and which bits does it give?
 *
 * @param {Object[]} list
 * @returns {{extended: boolean, mode: number}}
 */
export const equivMode = (list) => {
    let mode = 0;
    let mask = null;
    let extended = false;
    for (const e of list) {
        if (e.tag === USER_OBJ) {
            mode |= e.perm << 6;
        } else if (e.tag === GROUP_OBJ) {
            mode |= e.perm << 3;
        } else if (e.tag === OTHER) {
            mode |= e.perm;
        } else {
            extended = true;
            if (e.tag === MASK) {
                mask = e.perm;
            }
        }
    }
    if (mask !== null) {
        mode = (mode & ~0o70) | (mask << 3);
    }
    return {extended, mode};
};

/**
 * As acl_calc_mask(): the mask becomes the union of the group class entries.
 *
 * @param {Object[]} list
 */
export const calcMask = (list) => {
    let perm = 0;
    for (const e of list) {
        if (e.tag === USER || e.tag === GROUP_OBJ || e.tag === GROUP) {
            perm |= e.perm;
        }
    }
    const mask = find(list, MASK);
    if (mask) {
        mask.perm = perm;
    } else {
        list.push({tag: MASK, perm});
        sortEntries(list);
    }
};

/**
 * As acl_check(): is the ACL valid? The list is sorted, so only missing entries can be wrong.
 *
 * @param {Object[]} list
 * @returns {{error: string, entry: number}|null}
 */
export const checkEntries = (list) => {
    let state = USER_OBJ;
    let needsMask = false;
    const fail = (error, i) => ({error, entry: i});
    for (let i = 0; i < list.length; i++) {
        const tag = list[i].tag;
        if (tag === USER_OBJ) {
            if (state !== USER_OBJ) {
                return fail('Multiple entries of same type', i);
            }
            state = USER;
        } else if (tag === USER) {
            if (state !== USER) {
                return fail('Missing or wrong entry', i);
            }
            needsMask = true;
        } else if (tag === GROUP_OBJ) {
            if (state !== USER) {
                return fail(state >= GROUP || state === 0 ? 'Multiple entries of same type' : 'Missing or wrong entry', i);
            }
            state = GROUP;
        } else if (tag === GROUP) {
            if (state !== GROUP) {
                return fail('Missing or wrong entry', i);
            }
            needsMask = true;
        } else if (tag === MASK) {
            if (state !== GROUP) {
                return fail(state >= OTHER || state === 0 ? 'Multiple entries of same type' : 'Missing or wrong entry', i);
            }
            state = OTHER;
        } else if (tag === OTHER) {
            if (!(state === OTHER || (state === GROUP && !needsMask))) {
                return fail('Missing or wrong entry', i);
            }
            state = 0;
        }
    }
    return state === 0 ? null : fail('Missing or wrong entry', list.length);
};

/**
 * Store an access ACL in a node: the permission bits follow it, the extended part is kept only when needed.
 *
 * @param {Object} node
 * @param {Object[]} list valid ACL
 */
export const setAccess = (node, list) => {
    const {extended, mode} = equivMode(list);
    node.mode = (node.mode & ~0o777) | mode;
    if (extended) {
        node.acl = {
            group: find(list, GROUP_OBJ).perm,
            users: list.filter((e) => e.tag === USER).map((e) => [e.id, e.perm]),
            groups: list.filter((e) => e.tag === GROUP).map((e) => [e.id, e.perm]),
        };
    } else {
        delete node.acl;
    }
};

/**
 * Store a default ACL in a directory (an empty list removes it).
 *
 * @param {Object} node
 * @param {Object[]} list valid ACL or []
 */
export const setDefault = (node, list) => {
    if (!list.length) {
        delete node.dacl;
        return;
    }
    const mask = find(list, MASK);
    node.dacl = {
        user: find(list, USER_OBJ).perm,
        group: find(list, GROUP_OBJ).perm,
        other: find(list, OTHER).perm,
        mask: mask ? mask.perm : null,
        users: list.filter((e) => e.tag === USER).map((e) => [e.id, e.perm]),
        groups: list.filter((e) => e.tag === GROUP).map((e) => [e.id, e.perm]),
    };
};

/**
 * A copy of the ACLs of a node (cp -p), or null.
 *
 * @param {Object} node
 * @returns {Object|null}
 */
export const cloneAcls = (node) => {
    const copy = (a) => (a ? JSON.parse(JSON.stringify(a)) : undefined);
    return node.acl || node.dacl ? {acl: copy(node.acl), dacl: copy(node.dacl)} : null;
};

/**
 * A new file or directory in a directory with a default ACL gets it, cut by the mode of the creating call; the umask
 * is not used (posix_acl_create of Linux).
 *
 * @param {Object} node the new node
 * @param {Object} parent its directory
 * @param {number} mode permission bits the creating call asked for
 * @returns {boolean} false when the directory has no default ACL (the caller applies the umask)
 */
export const inheritAcl = (node, parent, mode) => {
    if (!parent.dacl) {
        return false;
    }
    const list = defaultEntries(parent);
    find(list, USER_OBJ).perm &= (mode >> 6) & 7;
    (find(list, MASK) || find(list, GROUP_OBJ)).perm &= (mode >> 3) & 7;
    find(list, OTHER).perm &= mode & 7;
    setAccess(node, list);
    if (node.type === 'dir') {
        node.dacl = JSON.parse(JSON.stringify(parent.dacl));
    }
    return true;
};

/**
 * Does the ACL of a node give the bit (r = 4, w = 2, x = 1) to a user who is not the owner (posix_acl_permission)?
 *
 * @param {Object} node node with node.acl
 * @param {number} uid
 * @param {number[]} gids primary and supplementary groups
 * @param {number} bit
 * @returns {boolean}
 */
export const aclAllows = (node, uid, gids, bit) => {
    const mask = (node.mode >> 3) & 7;
    const named = node.acl.users.find(([id]) => id === uid);
    if (named) {
        return (named[1] & mask & bit) !== 0;
    }
    let found = false;
    for (const [id, perm] of [[node.gid, node.acl.group], ...node.acl.groups]) {
        if (gids.includes(id)) {
            found = true;
            if (perm & mask & bit) {
                return true;
            }
        }
    }
    return found ? false : (node.mode & bit) !== 0;
};

/**
 * The rwx text of a perm.
 *
 * @param {number} p
 * @returns {string}
 */
export const rwx = (p) => ((p & 4) ? 'r' : '-') + ((p & 2) ? 'w' : '-') + ((p & 1) ? 'x' : '-');

/**
 * __acl_quote(): backslash and the given characters as octal escapes.
 *
 * @param {string} s
 * @param {string} chars
 * @returns {string}
 */
export const quote = (s, chars) => s.replace(/\\/g, '\\\\').replace(new RegExp(`[${chars}]`, 'g'),
    (c) => '\\' + c.charCodeAt(0).toString(8).padStart(3, '0'));

/**
 * Text of an ACL like acl_to_any_text().
 *
 * @param {Object} sh the shell (names)
 * @param {Object[]} list
 * @param {Object} [o]
 * @param {string} [o.prefix]
 * @param {string} [o.sep]
 * @param {boolean} [o.abbreviate]
 * @param {string} [o.effective] none, some or all
 * @param {boolean} [o.smart] align the effective comments (terminal)
 * @param {boolean} [o.numeric]
 * @returns {string}
 */
export const aclText = (sh, list, o = {}) => {
    const mask = o.effective && o.effective !== 'none' ? find(list, MASK) : null;
    const name = (e) => {
        if (o.numeric) {
            return String(e.id);
        }
        return quote(e.tag === USER ? sh.userName(e.id) : sh.groupName(e.id), ':, \\t\\n\\r');
    };
    return list.map((e) => {
        const word = {[USER_OBJ]: 'user', [USER]: 'user', [GROUP_OBJ]: 'group', [GROUP]: 'group', [MASK]: 'mask',
            [OTHER]: 'other'}[e.tag];
        let s = (o.prefix || '') + (o.abbreviate ? word[0] : word) + ':' +
            (e.tag === USER || e.tag === GROUP ? name(e) : '') + ':' + rwx(e.perm);
        if (mask && (e.tag === USER || e.tag === GROUP_OBJ || e.tag === GROUP)) {
            const eff = e.perm & mask.perm;
            if (eff !== e.perm || o.effective === 'all') {
                const x = o.smart ? Math.min(3, Math.floor(s.length / 8)) : 3;
                s += '\t'.repeat(4 - x) + '#effective:' + rwx(eff);
            }
        }
        return s;
    }).join(o.sep ?? '\n');
};

/**
 * Text of the extended ACLs of a node for snapshots: {acl, defaultAcl}, each only when present.
 *
 * @param {Object} sh
 * @param {Object} node
 * @returns {Object}
 */
export const aclSummary = (sh, node) => {
    const out = {};
    if (node.acl) {
        out.acl = aclText(sh, accessEntries(node), {sep: ','});
    }
    if (node.dacl) {
        out.defaultAcl = aclText(sh, defaultEntries(node), {sep: ','});
    }
    return out;
};
