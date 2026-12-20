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
 * getfacl and setfacl like the acl 2.3 tools of Linux.
 *
 * @module     filter_shelllab/engine/builtins_acl-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, max-depth, no-bitwise */

import {FsError, ERRORS} from './vfs-lazy';
import {USER_OBJ, USER, GROUP_OBJ, GROUP, MASK, OTHER, accessEntries, defaultEntries, setAccess, setDefault, aclText,
    sortEntries, find, equivMode, calcMask, checkEntries, quote} from './acl-lazy';

/** Perm bit of setfacl's X (execute when a directory or something is executable). */
const COND_EXEC = 8;

const VERSION = '2.3.2';

/**
 * As walk_tree() of the acl tools: call fn on the path and, when recursive, on everything below it.
 *
 * @param {Object} ctx
 * @param {string} path as typed
 * @param {Object} flags {recursive, logical, physical}
 * @param {Function} fn (path, node|null, {toplevel, symlink, error}) => number of errors
 * @returns {number} errors
 */
const walkTree = (ctx, path, flags, fn) => {
    const vfs = ctx.vfs;
    const cwd = ctx.shell.cwd;
    const visited = new Set();
    const rec = (p, depth) => {
        const info = {toplevel: depth === 0, symlink: false};
        let node;
        try {
            node = vfs.get(p, cwd, false);
        } catch (e) {
            if (e instanceof FsError) {
                return fn(p, null, Object.assign(info, {error: e.code}));
            }
            throw e;
        }
        const followTop = depth === 0 && !flags.physical;
        if (node.type === 'link') {
            info.symlink = true;
            if (flags.logical || followTop) {
                try {
                    node = vfs.get(p, cwd, true);
                } catch (e) {
                    if (e instanceof FsError) {
                        return fn(p, null, Object.assign(info, {error: e.code}));
                    }
                    throw e;
                }
            }
        }
        let err = fn(p, node, info);
        const followLinks = flags.logical;
        if (flags.recursive && node.type === 'dir' && (!info.symlink || followLinks)) {
            if (visited.has(node)) {
                return err;
            }
            visited.add(node);
            if (!vfs.can(node, 4)) {
                return err + fn(p, null, Object.assign({}, info, {error: 'EACCES'}));
            }
            for (const [name] of vfs.entries(node)) {
                ctx.shell.step();
                err += rec(`${p}/${name}`, depth + 1);
            }
        }
        return err;
    };
    return rec(path, 0);
};

/**
 * Should a walk skip this symbolic link (acl tools never touch the ACL of a link)?
 *
 * @param {Object} info
 * @param {Object} flags
 * @returns {boolean}
 */
const skipLink = (info, flags) => info.symlink && (flags.physical || !(info.toplevel || flags.logical));

/**
 * Parse long and short options in order like getopt_long (unique prefixes of long options are accepted).
 *
 * @param {string[]} args
 * @param {string} shorts letters; a letter followed by ':' takes a value
 * @param {Object} longs name => [key, takesValue]
 * @param {boolean} inOrder return operands in place (setfacl) instead of after the options
 * @returns {{items: Array, bad: boolean}} items of {key, value} or {operand}
 */
const parseArgs = (args, shorts, longs, inOrder) => {
    const items = [];
    const operands = [];
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--') {
            operands.push(...args.slice(i + 1));
            break;
        }
        if (a.startsWith('--')) {
            const eq = a.indexOf('=');
            const name = eq < 0 ? a.slice(2) : a.slice(2, eq);
            let match = longs[name] ? [name] : Object.keys(longs).filter((n) => n.startsWith(name));
            if (match.length !== 1) {
                return {items, bad: true, unknown: a, ambiguous: match.length > 1};
            }
            const [key, takes] = longs[match[0]];
            if (takes) {
                let value = eq < 0 ? args[++i] : a.slice(eq + 1);
                if (value === undefined) {
                    return {items, bad: true, missing: match[0]};
                }
                items.push({key, value});
            } else if (eq >= 0) {
                return {items, bad: true, unknown: a};
            } else {
                items.push({key});
            }
            continue;
        }
        if (a.startsWith('-') && a.length > 1) {
            for (let j = 1; j < a.length; j++) {
                const pos = shorts.indexOf(a[j]);
                if (pos < 0 || a[j] === ':') {
                    return {items, bad: true, letter: a[j]};
                }
                if (shorts[pos + 1] === ':') {
                    const value = j + 1 < a.length ? a.slice(j + 1) : args[++i];
                    if (value === undefined) {
                        return {items, bad: true, missingLetter: a[j]};
                    }
                    items.push({key: a[j], value});
                    break;
                }
                items.push({key: a[j]});
            }
            continue;
        }
        if (inOrder) {
            items.push({operand: a});
        } else {
            operands.push(a);
        }
    }
    items.push(...operands.map((operand) => ({operand})));
    return {items, bad: false};
};

/**
 * The getfacl command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const getfacl = (ctx) => {
    const sh = ctx.shell;
    const longs = {
        'access': ['a'], 'omit-header': ['c'], 'all-effective': ['e'], 'no-effective': ['E'], 'skip-base': ['s'],
        'recursive': ['R'], 'logical': ['L'], 'physical': ['P'], 'tabular': ['t'], 'absolute-names': ['p'],
        'numeric': ['n'], 'one-file-system': ['1'], 'default': ['d'], 'version': ['v'], 'help': ['h'],
    };
    const parsed = parseArgs(ctx.args, 'aceEsRLPtpndvh', longs, false);
    const synopsis = () => {
        ctx.err("Usage: getfacl [-aceEsRLPtpndvh] file ...\nTry `getfacl --help' for more information.\n");
        return 2;
    };
    if (parsed.bad) {
        if (parsed.letter) {
            ctx.err(`getfacl: invalid option -- '${parsed.letter}'\n`);
        } else if (parsed.ambiguous) {
            ctx.err(`getfacl: option '${parsed.unknown.split('=')[0]}' is ambiguous\n`);
        } else if (parsed.unknown) {
            ctx.err(parsed.unknown.includes('=') && longs[parsed.unknown.slice(2).split('=')[0]]
                ? `getfacl: option '${parsed.unknown.split('=')[0]}' doesn't allow an argument\n`
                : `getfacl: unrecognized option '${parsed.unknown}'\n`);
        }
        return synopsis();
    }
    const o = {effective: 'some', comments: true, strip: true};
    const flags = {};
    const files = [];
    for (const it of parsed.items) {
        if (it.operand !== undefined) {
            files.push(it.operand);
            continue;
        }
        switch (it.key) {
            case 'a': o.access = true; break;
            case 'd': o.def = true; break;
            case 'c': o.comments = false; break;
            case 'e': o.all = true; break;
            case 'E': o.noEffective = true; break;
            case 'R': flags.recursive = true; break;
            case 'L':
                Object.assign(flags, {logical: true, physical: false});
                break;
            case 'P':
                Object.assign(flags, {physical: true, logical: false});
                break;
            case 's': o.skipBase = true; break;
            case 'p': o.strip = false; break;
            case 't':
                ctx.err('getfacl: -t (tabular output) is not supported by ShellLab\n');
                return 2;
            case 'n': o.numeric = true; break;
            case 'v': ctx.out(`getfacl ${VERSION}\n`); return 0;
            case 'h':
                ctx.out(`getfacl ${VERSION} -- get file access control lists\n` +
                    'Usage: getfacl [-aceEsRLPtpndvh] file ...\n' +
                    '  -a, --access            display the file access control list only\n' +
                    '  -d, --default           display the default access control list only\n' +
                    '  -c, --omit-header       do not display the comment header\n' +
                    '  -e, --all-effective     print all effective rights\n' +
                    '  -E, --no-effective      print no effective rights\n' +
                    '  -s, --skip-base         skip files that only have the base entries\n' +
                    '  -R, --recursive         recurse into subdirectories\n' +
                    '  -L, --logical           logical walk, follow symbolic links\n' +
                    '  -P, --physical          physical walk, do not follow symbolic links\n' +
                    '  -t, --tabular           use tabular output format\n' +
                    '  -n, --numeric           print numeric user/group identifiers\n' +
                    '      --one-file-system   skip files on different filesystems\n' +
                    "  -p, --absolute-names    don't strip leading '/' in pathnames\n" +
                    '  -v, --version           print version and exit\n' +
                    '  -h, --help              this help text\n');
                return 0;
            default: break;
        }
    }
    let effective = o.all ? 'all' : 'some';
    if (o.noEffective) {
        effective = 'none';
    }
    if (!o.access && !o.def) {
        o.access = true;
        o.def = true;
    }
    if (!files.length) {
        return synopsis();
    }
    let warned = false;
    const text = {effective, smart: sh.tty, numeric: o.numeric};
    const print = (path, node, info) => {
        if (info.error) {
            ctx.err(`getfacl: ${quote(path, '\\n\\r')}: ${ERRORS[info.error]}\n`);
            return 1;
        }
        if (skipLink(info, flags)) {
            return 0;
        }
        const acl = o.access ? accessEntries(node) : null;
        const dacl = o.def && node.type === 'dir' && node.dacl ? defaultEntries(node) : null;
        if (o.skipBase && (!acl || !node.acl) && !dacl) {
            return 0;
        }
        let shown = path;
        if (o.strip) {
            if (shown.startsWith('/')) {
                if (!warned) {
                    ctx.err("getfacl: Removing leading '/' from absolute path names\n");
                    warned = true;
                }
                shown = shown.replace(/^\/+/, '');
            } else if (shown.startsWith('./')) {
                shown = shown.slice(1).replace(/^\/+/, '');
            }
            if (shown === '') {
                shown = '.';
            }
        }
        let out = '';
        if (o.comments) {
            const user = o.numeric ? String(node.uid) : sh.userName(node.uid);
            const group = o.numeric ? String(node.gid) : sh.groupName(node.gid);
            out += `# file: ${quote(shown, '\\n\\r')}\n# owner: ${quote(user, ' \\t\\n\\r')}\n` +
                `# group: ${quote(group, ' \\t\\n\\r')}\n`;
            if (node.mode & 0o7000) {
                out += `# flags: ${node.mode & 0o4000 ? 's' : '-'}${node.mode & 0o2000 ? 's' : '-'}` +
                    `${node.mode & 0o1000 ? 't' : '-'}\n`;
            }
        }
        if (acl) {
            out += aclText(sh, acl, text) + '\n';
        }
        if (dacl) {
            out += aclText(sh, dacl, Object.assign({prefix: o.access ? 'default:' : ''}, text)) + '\n';
        }
        if (acl || dacl || o.comments) {
            out += '\n';
        }
        ctx.out(out);
        return 0;
    };
    let errors = 0;
    for (const f of files) {
        if (f === '-') {
            for (const line of ctx.stdin.split('\n')) {
                if (line !== '') {
                    errors += walkTree(ctx, line, flags, print);
                }
            }
            continue;
        }
        errors += walkTree(ctx, f, flags, print);
    }
    return errors ? 1 : 0;
};

/**
 * As get_uid()/get_gid() of the acl tools: a name or a number.
 *
 * @param {Object} sh
 * @param {string} name
 * @param {boolean} group
 * @returns {number|null}
 */
const lookupId = (sh, name, group) => {
    const unq = name.replace(/\\([0-7]{3})/g, (m, o) => String.fromCharCode(parseInt(o, 8))).replace(/\\\\/g, '\\');
    if (group ? sh.groups[unq] !== undefined : sh.users[unq] !== undefined) {
        return group ? sh.groups[unq] : sh.users[unq].uid;
    }
    return /^[0-9]+$/.test(unq) && Number(unq) <= 0xfffffffe ? Number(unq) : null;
};

/**
 * As parse_acl_cmd() and parse_acl_seq() of setfacl: entries separated by commas.
 *
 * @param {Object} sh
 * @param {string} text
 * @param {Object} mode {cmd, withPerm, promote, allowDefault}
 * @param {boolean} single one entry per text (a line of a file); the rest may be a # comment
 * @returns {{cmds: Object[], which: number}} which is -1 on success, else the index where parsing stopped
 */
const parseSeq = (sh, text, mode, single = false) => {
    let i = 0;
    const ws = () => {
        while (' \t\n\r'.includes(text[i]) && i < text.length) {
            i++;
        }
    };
    const at = () => (i < text.length ? text[i] : '\0');
    const skipTag = (token) => {
        let j = i;
        while (j < text.length && ' \t\n\r'.includes(text[j])) {
            j++;
        }
        if (text.startsWith(token, j)) {
            j += token.length;
        } else if (text[j] === token[0]) {
            j++;
        } else {
            return false;
        }
        while (j < text.length && ' \t\n\r'.includes(text[j])) {
            j++;
        }
        if (text[j] === ':') {
            i = j + 1;
            return true;
        }
        if (j >= text.length || text[j] === ',') {
            i = j;
            return true;
        }
        return false;
    };
    const token = () => {
        ws();
        let e = i;
        while (e < text.length && !'\r\n:,'.includes(text[e])) {
            e++;
        }
        const t = text.slice(i, e).replace(/[ \t\n\r]+$/, '');
        i = e < text.length && text[e] === ':' ? e + 1 : e;
        return t === '' ? null : t;
    };
    const parseOne = () => {
        const cmd = {cmd: mode.cmd, type: mode.promote ? 'default' : 'access', perm: 0};
        if (mode.allowDefault) {
            const backup = i;
            if (skipTag('default')) {
                if (mode.promote) {
                    i = backup;
                    return null;
                }
                cmd.type = 'default';
            }
        }
        const userEntry = (group) => {
            const backup = i;
            const t = token();
            if (t === null) {
                cmd.tag = group ? GROUP_OBJ : USER_OBJ;
                return true;
            }
            cmd.tag = group ? GROUP : USER;
            cmd.id = lookupId(sh, t, group);
            if (cmd.id === null) {
                i = backup;
                return false;
            }
            return true;
        };
        const c = at();
        let ok = true;
        if (c === 'g' && skipTag('group')) {
            ok = userEntry(true);
        } else if ((c === 'o' && skipTag('other')) || (c === 'm' && skipTag('mask'))) {
            ws();
            if (at() === ':') {
                i++;
            }
            cmd.tag = c === 'o' ? OTHER : MASK;
        } else {
            if (c === 'u') {
                skipTag('user');
            }
            ok = userEntry(false);
        }
        if (!ok) {
            return null;
        }
        ws();
        if (at() === ',' || at() === '\0') {
            return mode.withPerm ? null : cmd;
        }
        if (!mode.withPerm) {
            return cmd;
        }
        if (at() >= '0' && at() <= '7') {
            while (at() === '0') {
                i++;
            }
            if (at() >= '1' && at() <= '7') {
                cmd.perm = Number(text[i++]);
            }
            return cmd;
        }
        for (let n = 0; ; n++, i++) {
            const bit = {r: 4, w: 2, x: 1, X: COND_EXEC, '-': 0}[at()];
            if (bit === undefined) {
                return n === 0 ? null : cmd;
            }
            if (cmd.perm & bit) {
                return null;
            }
            cmd.perm |= bit;
        }
    };
    const cmds = [];
    while (i < text.length) {
        const cmd = parseOne();
        if (!cmd) {
            return {cmds, which: i};
        }
        cmds.push(cmd);
        ws();
        if (single || at() !== ',') {
            break;
        }
        i++;
    }
    if (single && at() === '#') {
        return {cmds, which: -1};
    }
    return {cmds, which: i < text.length ? i : -1};
};

/**
 * As read_acl_seq(): entries of a file, one per line (# comments and blank lines skipped; with multi a blank line after
 * entries ends the block).
 *
 * @param {Object} sh
 * @param {string[]} lines
 * @param {number} start index of the first line
 * @param {Object} mode
 * @param {boolean} multi
 * @returns {{cmds: Object[], next: number, error: number|null}} error is the 1-based line number
 */
const readSeq = (sh, lines, start, mode, multi) => {
    const cmds = [];
    let n = start;
    for (; n < lines.length; n++) {
        const line = lines[n];
        const trimmed = line.replace(/^[ \t\n\r]+/, '');
        if (trimmed === '') {
            if (multi) {
                return {cmds, next: n + 1, error: null};
            }
            continue;
        }
        if (trimmed.startsWith('#')) {
            continue;
        }
        const r = parseSeq(sh, trimmed, mode, true);
        if (r.which >= 0 || !r.cmds.length) {
            return {cmds, next: n + 1, error: n + 1};
        }
        cmds.push(...r.cmds);
    }
    return {cmds, next: n, error: null};
};

/**
 * Lines of a file or of the standard input.
 *
 * @param {Object} ctx
 * @param {string} name
 * @returns {string[]}
 */
const fileLines = (ctx, name) => {
    let text;
    if (name === '-') {
        text = ctx.stdin;
    } else {
        const node = ctx.vfs.get(name, ctx.shell.cwd);
        if (node.type === 'dir') {
            throw new FsError('EISDIR', name);
        }
        if (!ctx.vfs.can(node, 4)) {
            throw new FsError('EACCES', name);
        }
        text = node.content;
    }
    const lines = text.split('\n');
    if (lines[lines.length - 1] === '') {
        lines.pop();
    }
    return lines;
};

/**
 * As do_set() of setfacl: run the commands on one file.
 *
 * @param {Object} ctx
 * @param {string} path
 * @param {Object} node
 * @param {Object[]} seq
 * @param {Object} o options {recalc, test, recursive}
 * @returns {number} errors
 */
const doSet = (ctx, path, node, seq, o) => {
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    const isDir = node.type === 'dir';
    const copy = (list) => list.map((e) => Object.assign({}, e));
    const st = {access: null, 'default': null, oldAccess: null, oldDefault: null};
    let accessModified = false;
    let defaultModified = false;
    let maskGiven = false;
    let defaultMaskGiven = false;
    const retrieve = (type) => {
        if (st[type]) {
            return;
        }
        if (type === 'access') {
            st.oldAccess = accessEntries(node);
            st.access = copy(st.oldAccess);
        } else {
            st.oldDefault = isDir ? defaultEntries(node) : [];
            st.default = copy(st.oldDefault);
        }
    };
    for (const cmd of seq) {
        if (cmd.type === 'access') {
            accessModified = true;
            maskGiven = maskGiven || cmd.tag === MASK;
        } else {
            defaultModified = true;
            defaultMaskGiven = defaultMaskGiven || cmd.tag === MASK;
        }
        retrieve(cmd.type);
        const list = st[cmd.type];
        let perm = cmd.perm;
        if (perm & COND_EXEC) {
            perm &= 7;
            if (isDir || list.some((e) => e.perm & 1)) {
                perm |= 1;
            }
        }
        if (cmd.cmd === 'replace') {
            let ent = find(list, cmd.tag, cmd.id);
            if (!ent) {
                ent = {tag: cmd.tag, perm: 0};
                if (cmd.id !== undefined) {
                    ent.id = cmd.id;
                }
                list.push(ent);
                sortEntries(list);
            }
            ent.perm = perm;
        } else if (cmd.cmd === 'remove') {
            const ent = find(list, cmd.tag, cmd.id);
            if (ent) {
                list.splice(list.indexOf(ent), 1);
            }
        } else if (cmd.cmd === 'removeExtended') {
            const mask = find(list, MASK);
            const group = find(list, GROUP_OBJ);
            if (mask && group) {
                group.perm &= mask.perm;
            }
            st.access = list.filter((e) => e.tag !== USER && e.tag !== GROUP && e.tag !== MASK);
        } else {
            st[cmd.type] = [];
        }
    }
    if (st.default && st.default.length) {
        for (const tag of [USER_OBJ, GROUP_OBJ, OTHER]) {
            if (!find(st.default, tag)) {
                retrieve('access');
                const from = find(st.access, tag);
                if (from) {
                    st.default.push({tag, perm: from.perm});
                    sortEntries(st.default);
                }
            }
        }
    }
    const fix = (type, given, kind) => {
        const list = st[type];
        if (equivMode(list).extended) {
            if (!given && !find(list, MASK)) {
                const group = find(list, GROUP_OBJ);
                if (group) {
                    list.push({tag: MASK, perm: group.perm});
                    sortEntries(list);
                }
            }
            if (o.recalc !== -1 && (!given || o.recalc === 1)) {
                calcMask(list);
            }
        }
        const bad = checkEntries(list);
        if (bad) {
            ctx.err(`setfacl: ${path}: Malformed ${kind} ACL \`${aclText(sh, list, {sep: ','})}': ${bad.error} at entry ` +
                `${bad.entry + 1}\n`);
            return false;
        }
        return true;
    };
    if (st.access && accessModified && !fix('access', maskGiven, 'access')) {
        return 1;
    }
    if (st.default && st.default.length && defaultModified && !fix('default', defaultMaskGiven, 'default')) {
        return 1;
    }
    if (st.default && !isDir && o.recursive) {
        st.default = null;
    }
    const same = (a, b) => a.length === b.length && a.every((e, k) => e.tag === b[k].tag && e.id === b[k].id &&
        e.perm === b[k].perm);
    if (st.access && st.oldAccess && same(st.access, st.oldAccess)) {
        st.access = null;
    }
    if (st.default && st.oldDefault && same(st.default, st.oldDefault)) {
        st.default = null;
    }
    if (o.test) {
        const show = (list, prefix) => (list ? aclText(sh, list, {sep: ',', abbreviate: true, prefix}) : '*');
        ctx.out(`${path}: ${show(st.access)},${show(st.default, 'd:')}\n`);
        return 0;
    }
    const owner = vfs.uid === 0 || vfs.uid === node.uid;
    if (st.access) {
        if (!owner) {
            ctx.err(`setfacl: ${path}: ${ERRORS.EPERM}\n`);
            return 1;
        }
        setAccess(node, st.access);
        const gids = [vfs.gid, ...(vfs.groups || [])];
        if (vfs.uid !== 0 && !gids.includes(node.gid)) {
            node.mode &= ~0o2000;
        }
    }
    if (st.default) {
        if (isDir) {
            if (!owner) {
                ctx.err(`setfacl: ${path}: ${ERRORS.EPERM}\n`);
                return 1;
            }
            setDefault(node, st.default);
        } else if (st.default.length) {
            ctx.err(`setfacl: ${path}: Only directories can have default ACLs\n`);
            return 1;
        }
    }
    return 0;
};

const SETFACL_SYNOPSIS = "Usage: setfacl [-bkndRLP] { -m|-M|-x|-X ... } file ...\nTry `setfacl --help' for more information.\n";

/**
 * The setfacl --restore input: the blocks of a getfacl dump.
 *
 * @param {Object} ctx
 * @param {string} name file or -
 * @param {Object} o
 * @returns {number} status
 */
const restore = (ctx, name, o) => {
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    let lines;
    try {
        lines = fileLines(ctx, name);
    } catch (e) {
        if (e instanceof FsError) {
            ctx.err(`setfacl: ${name}: ${ERRORS[e.code]}\n`);
            return 2;
        }
        throw e;
    }
    let n = 0;
    let status = 0;
    for (;;) {
        // As read_acl_comments().
        let path = null;
        let uid = null;
        let gid = null;
        let flagBits = 0;
        let comments = false;
        const backup = n;
        for (; n < lines.length; n++) {
            const t = lines[n].replace(/^[ \t\r]+/, '');
            if (t === '') {
                continue;
            }
            if (!t.startsWith('#')) {
                break;
            }
            comments = true;
            const c = t.slice(1).replace(/^[ \t\n\r]+/, '').replace(/\r+$/, '');
            const value = (k) => c.slice(k).replace(/^[ \t\n\r]+/, '')
                .replace(/\\([0-7]{3})/g, (m, x) => String.fromCharCode(parseInt(x, 8))).replace(/\\\\/g, '\\');
            if (c.startsWith('file:')) {
                path = value(5);
            } else if (c.startsWith('owner:')) {
                uid = lookupId(sh, value(6), false);
            } else if (c.startsWith('group:')) {
                gid = lookupId(sh, value(6), true);
            } else if (c.startsWith('flags:')) {
                const f = value(6);
                flagBits = (f[0] === 's' ? 0o4000 : 0) | (f[1] === 's' ? 0o2000 : 0) | (f[2] === 't' ? 0o1000 : 0);
            }
        }
        if (!comments) {
            return status;
        }
        if (path === null) {
            ctx.err(name === '-' ? `setfacl: No filename found in line ${backup} of standard input, aborting\n`
                : `setfacl: ${name}: No filename found in line ${backup}, aborting\n`);
            return 1;
        }
        const r = readSeq(sh, lines, n, {cmd: 'replace', withPerm: true, allowDefault: true}, true);
        if (r.error !== null) {
            ctx.err(`setfacl: ${name}: ${ERRORS.EINVAL} in line ${r.error}\n`);
            return 1;
        }
        n = r.next;
        const seq = [{cmd: 'removeAcl', type: 'access'}, {cmd: 'removeAcl', type: 'default'}, ...r.cmds];
        let node;
        try {
            node = vfs.get(path, sh.cwd);
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            ctx.err(`setfacl: ${path}: ${ERRORS[e.code]}\n`);
            status = 1;
            continue;
        }
        if (doSet(ctx, path, node, seq, Object.assign({}, o, {recursive: false}))) {
            status = 1;
            continue;
        }
        if (o.test) {
            continue;
        }
        const newUid = uid !== null && uid !== node.uid ? uid : null;
        const newGid = gid !== null && gid !== node.gid ? gid : null;
        if (newUid !== null || newGid !== null) {
            const gids = [vfs.gid, ...(vfs.groups || [])];
            if (vfs.uid !== 0 && (newUid !== null || node.uid !== vfs.uid || !gids.includes(newGid))) {
                ctx.err(`setfacl: ${path}: Cannot change owner/group: ${ERRORS.EPERM}\n`);
                status = 1;
            } else {
                node.uid = newUid ?? node.uid;
                node.gid = newGid ?? node.gid;
                node.mode &= ~0o6000;
            }
        }
        if ((node.mode & 0o7000) !== flagBits) {
            if (vfs.uid !== 0 && vfs.uid !== node.uid) {
                ctx.err(`setfacl: ${path}: Cannot change mode: ${ERRORS.EPERM}\n`);
                status = 1;
            } else {
                node.mode = (node.mode & 0o777) | flagBits;
            }
        }
    }
};

/**
 * The setfacl command: options and file names are handled in order, like the real tool.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const setfacl = (ctx) => {
    const sh = ctx.shell;
    const longs = {
        'set': ['s', true], 'set-file': ['S', true], 'mask': ['r'], 'recursive': ['R'], 'logical': ['L'],
        'physical': ['P'], 'restore': ['B', true], 'test': ['t'], 'modify': ['m', true], 'modify-file': ['M', true],
        'remove': ['x', true], 'remove-file': ['X', true], 'default': ['d'], 'no-mask': ['n'], 'remove-all': ['b'],
        'remove-default': ['k'], 'version': ['v'], 'help': ['h'],
    };
    const parsed = parseArgs(ctx.args, 'bkndvhm:M:x:X:RLP', longs, true);
    const o = {recalc: 0, test: false};
    const flags = {};
    let promote = false;
    let seq = [];
    let sawFiles = false;
    let status = 0;
    const nextFile = (arg) => {
        let errors = 0;
        const run = (p) => walkTree(ctx, p, flags, (path, node, info) => {
            if (info.error) {
                ctx.err(`setfacl: ${path}: ${ERRORS[info.error]}\n`);
                return 1;
            }
            if (skipLink(info, flags)) {
                return 0;
            }
            return doSet(ctx, path, node, seq, Object.assign({}, o, {recursive: !!flags.recursive}));
        });
        if (arg === '-') {
            for (const line of ctx.stdin.split('\n')) {
                if (line !== '') {
                    errors = run(line);
                }
            }
        } else {
            errors = run(arg);
        }
        return errors ? 1 : 0;
    };
    for (const it of parsed.items) {
        if (it.operand === undefined && sawFiles) {
            seq = [];
            sawFiles = false;
        }
        if (it.operand !== undefined) {
            if (!seq.length) {
                ctx.err(SETFACL_SYNOPSIS);
                return 2;
            }
            sawFiles = true;
            const s = nextFile(it.operand);
            status = status || s;
            continue;
        }
        const k = it.key;
        if (k === 'b') {
            seq.push({cmd: 'removeExtended', type: 'access'}, {cmd: 'removeAcl', type: 'default'});
        } else if (k === 'k') {
            seq.push({cmd: 'removeAcl', type: 'default'});
        } else if (k === 'n') {
            o.recalc = -1;
        } else if (k === 'r') {
            o.recalc = 1;
        } else if (k === 'd') {
            promote = true;
        } else if (k === 'R') {
            flags.recursive = true;
        } else if (k === 'L') {
            flags.logical = true;
            flags.physical = false;
        } else if (k === 'P') {
            flags.physical = true;
            flags.logical = false;
        } else if (k === 't') {
            o.test = true;
        } else if (k === 'v') {
            ctx.out(`setfacl ${VERSION}\n`);
            return 0;
        } else if (k === 'h') {
            ctx.out(`setfacl ${VERSION} -- set file access control lists\n` +
                'Usage: setfacl [-bkndRLP] { -m|-M|-x|-X ... } file ...\n' +
                '  -m, --modify=acl        modify the current ACL(s) of file(s)\n' +
                '  -M, --modify-file=file  read ACL entries to modify from file\n' +
                '  -x, --remove=acl        remove entries from the ACL(s) of file(s)\n' +
                '  -X, --remove-file=file  read ACL entries to remove from file\n' +
                '  -b, --remove-all        remove all extended ACL entries\n' +
                '  -k, --remove-default    remove the default ACL\n' +
                '      --set=acl           set the ACL of file(s), replacing the current ACL\n' +
                '      --set-file=file     read ACL entries to set from file\n' +
                '      --mask              do recalculate the effective rights mask\n' +
                "  -n, --no-mask           don't recalculate the effective rights mask\n" +
                '  -d, --default           operations apply to the default ACL\n' +
                '  -R, --recursive         recurse into subdirectories\n' +
                '  -L, --logical           logical walk, follow symbolic links\n' +
                '  -P, --physical          physical walk, do not follow symbolic links\n' +
                '      --restore=file      restore ACLs (inverse of `getfacl -R\')\n' +
                '      --test              test mode (ACLs are not modified)\n' +
                '  -v, --version           print version and exit\n' +
                '  -h, --help              this help text\n');
            return 0;
        } else if (k === 'B') {
            sawFiles = true;
            status = restore(ctx, it.value, o);
            if (status !== 0) {
                return status;
            }
        } else {
            const isSet = k === 's' || k === 'S';
            const remove = k === 'x' || k === 'X';
            const mode = {cmd: remove ? 'remove' : 'replace', withPerm: !remove, promote, allowDefault: true};
            const start = seq.length;
            if (isSet) {
                seq.push({cmd: 'removeAcl', type: 'access'}, {cmd: 'removeAcl', type: 'default'});
            }
            if (k === 'S' || k === 'M' || k === 'X') {
                let lines;
                try {
                    lines = fileLines(ctx, it.value);
                } catch (e) {
                    if (e instanceof FsError) {
                        ctx.err(`setfacl: ${it.value}: ${ERRORS[e.code]}\n`);
                        return 2;
                    }
                    throw e;
                }
                const r = readSeq(sh, lines, 0, mode, false);
                if (r.error !== null) {
                    ctx.err(it.value === '-' ? `setfacl: ${ERRORS.EINVAL} in line ${r.error} of standard input\n`
                        : `setfacl: ${ERRORS.EINVAL} in line ${r.error} of file ${it.value}\n`);
                    return 2;
                }
                seq.push(...r.cmds);
            } else {
                const r = parseSeq(sh, it.value, mode);
                if (r.which >= 0) {
                    ctx.err(r.which >= it.value.length ? `setfacl: Option -${k} incomplete\n`
                        : `setfacl: Option -${k}: ${ERRORS.EINVAL} near character ${r.which + 1}\n`);
                    return 2;
                }
                seq.push(...r.cmds);
            }
            if (isSet) {
                const added = seq.slice(start + 2);
                if (!added.some((c) => c.type === 'default')) {
                    seq.splice(start + 1, 1);
                }
                if (!added.some((c) => c.type === 'access')) {
                    seq.splice(start, 1);
                }
            }
        }
    }
    if (parsed.bad) {
        ctx.err(SETFACL_SYNOPSIS);
        return 2;
    }
    if (!sawFiles) {
        ctx.err(SETFACL_SYNOPSIS);
        return 2;
    }
    return status;
};

export const aclCommands = {getfacl, setfacl};
