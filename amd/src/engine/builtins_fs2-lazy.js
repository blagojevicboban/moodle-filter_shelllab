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
 * File commands of phase 1: rmdir, cp, mv, ln, readlink, realpath, stat, find, chown, chgrp, du, tree.
 *
 * @module     filter_shelllab/engine/builtins_fs2-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, max-depth, no-bitwise, no-nested-ternary */

import {FsError, ERRORS} from './vfs-lazy';
import {getopt, badOption, qa, qc, qf} from './common-lazy';
import {modeString, linkCount, sizeOf, blocksOf, human, applyMode} from './builtins_fs-lazy';
import {globRegex} from './glob-lazy';
import {strftime} from './builtins_sys-lazy';
import {cloneAcls, inheritAcl} from './acl-lazy';

/**
 * Last component of a path as typed ('d/' gives 'd').
 *
 * @param {string} path
 * @returns {string}
 */
const baseName = (path) => {
    const trimmed = path.replace(/\/+$/, '');
    return trimmed === '' ? '/' : trimmed.split('/').pop();
};

/**
 * For cp -p: the mode and the ACLs of the source.
 *
 * @param {Object} dst
 * @param {Object} src
 */
const copyAcls = (dst, src) => {
    dst.mode = src.mode;
    const acls = cloneAcls(src);
    delete dst.acl;
    delete dst.dacl;
    if (acls && acls.acl) {
        dst.acl = acls.acl;
    }
    if (acls && acls.dacl && dst.type === 'dir') {
        dst.dacl = acls.dacl;
    }
};

/**
 * Join a directory as typed and a name.
 *
 * @param {string} dir
 * @param {string} name
 * @returns {string}
 */
const join = (dir, name) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`);

/**
 * The node of a path, or null when it does not exist.
 *
 * @param {Object} vfs
 * @param {string} path
 * @param {string} cwd
 * @param {boolean} [follow=true]
 * @returns {Object|null}
 */
const nodeOrNull = (vfs, path, cwd, follow = true) => {
    try {
        return vfs.lookup(path, cwd, follow).node;
    } catch (e) {
        if (e instanceof FsError) {
            return null;
        }
        throw e;
    }
};

/**
 * Is node a or one of its ancestors the node d?
 *
 * @param {Object} vfs
 * @param {Object} node
 * @param {Object} d
 * @returns {boolean}
 */
const inside = (vfs, node, d) => {
    for (let n = node; ; n = n.parent) {
        if (n === d) {
            return true;
        }
        if (n === vfs.root) {
            return false;
        }
    }
};

/**
 * Glob pattern of find -name and -path as the chars of globRegex (backslash quotes the next character).
 *
 * @param {string} pattern
 * @returns {Array<{c: string, g: boolean}>}
 */
const globChars = (pattern) => {
    const out = [];
    for (let i = 0; i < pattern.length; i++) {
        if (pattern[i] === '\\' && i + 1 < pattern.length) {
            out.push({c: pattern[++i], g: false});
        } else {
            out.push({c: pattern[i], g: true});
        }
    }
    return out;
};

/**
 * Ask a yes/no question on stderr and read the answer from stdin (cp -i, mv -i, rm -i).
 *
 * @param {Object} ctx
 * @param {string} question
 * @returns {boolean}
 */
const confirm = (ctx, question) => {
    ctx.err(question);
    const answer = ctx.reader.line();
    return answer !== null && /^[yY]/.test(answer);
};

/**
 * The rmdir command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const rmdir = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {
        flags: 'pv', 'long': {'--parents': 'p', '--verbose': 'v', '--ignore-fail-on-non-empty': 'I'},
    });
    if (bad) {
        ctx.err(badOption('rmdir', bad));
        return 1;
    }
    if (!operands.length) {
        ctx.err("rmdir: missing operand\nTry 'rmdir --help' for more information.\n");
        return 1;
    }
    let code = 0;
    const remove = (path) => {
        if (opts.v) {
            ctx.out(`rmdir: removing directory, ${qa(path)}\n`);
        }
        try {
            ctx.vfs.rmdir(path, ctx.shell.cwd);
            return true;
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            if (!(opts.I && e.code === 'ENOTEMPTY')) {
                ctx.err(`rmdir: failed to remove ${qa(path)}: ${ERRORS[e.code]}\n`);
                code = 1;
            }
            return false;
        }
    };
    for (const name of operands) {
        let path = name.replace(/\/+$/, '') || '/';
        if (!remove(path) || !opts.p) {
            continue;
        }
        while (path.includes('/')) {
            path = path.slice(0, path.lastIndexOf('/')).replace(/\/+$/, '');
            if (path === '' || !remove(path)) {
                break;
            }
        }
    }
    return code;
};

/**
 * Check the operands of cp and mv; returns the list of [source, destination] pairs or null after a message.
 *
 * @param {Object} ctx
 * @param {string} cmd
 * @param {string[]} operands
 * @param {boolean} noTarget -T: the destination is the name itself
 * @returns {Array<[string, string]>|null}
 */
const pairs = (ctx, cmd, operands, noTarget) => {
    if (operands.length === 0) {
        ctx.err(`${cmd}: missing file operand\nTry '${cmd} --help' for more information.\n`);
        return null;
    }
    if (operands.length === 1) {
        ctx.err(`${cmd}: missing destination file operand after ${qa(operands[0])}\nTry '${cmd} --help' for more information.\n`);
        return null;
    }
    const dest = operands[operands.length - 1];
    const sources = operands.slice(0, -1);
    const node = nodeOrNull(ctx.vfs, dest, ctx.shell.cwd);
    if (sources.length > 1 && (!node || node.type !== 'dir')) {
        ctx.err(`${cmd}: target ${qa(dest)}: ${node ? 'Not a directory' : 'No such file or directory'}\n`);
        return null;
    }
    if (node && node.type === 'dir' && !noTarget) {
        return sources.map((s) => [s, join(dest, baseName(s))]);
    }
    return [[sources[0], dest]];
};

/**
 * The cp command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const cp = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {
        flags: 'rRapvnifuTPLd',
        'long': {'--recursive': 'r', '--archive': 'a', '--verbose': 'v', '--no-clobber': 'n', '--interactive': 'i',
            '--force': 'f', '--update': 'u', '--preserve': 'p', '--no-target-directory': 'T'},
    });
    if (bad) {
        ctx.err(badOption('cp', bad));
        return 1;
    }
    const recursive = opts.r || opts.R || opts.a;
    const preserve = opts.p || opts.a;
    const vfs = ctx.vfs;
    const cwd = ctx.shell.cwd;
    if (opts.n) {
        ctx.err('cp: warning: behavior of -n is non-portable and may change in future; use --update=none instead\n');
    }
    const list = pairs(ctx, 'cp', operands, opts.T);
    if (!list) {
        return 1;
    }
    let code = 0;
    const fail = (text) => {
        ctx.err(`cp: ${text}\n`);
        code = 1;
    };
    const copyFile = (src, node, dst) => {
        const existing = nodeOrNull(vfs, dst, cwd);
        if (existing) {
            if (existing === node) {
                fail(`${qa(src)} and ${qa(dst)} are the same file`);
                return;
            }
            if (existing.type === 'dir') {
                fail(`cannot overwrite directory ${qa(dst)} with non-directory`);
                return;
            }
            if (opts.n || (opts.u && existing.mtime >= node.mtime)) {
                return;
            }
            if (opts.i && !confirm(ctx, `cp: overwrite ${qa(dst)}? `)) {
                code = 1;
                return;
            }
        }
        if (node.type === 'link' && recursive) {
            vfs.symlink(node.target, dst, cwd);
        } else {
            if (!vfs.can(node, 4)) {
                fail(`cannot open ${qa(src)} for reading: Permission denied`);
                return;
            }
            let fresh = !existing;
            if (existing && !vfs.can(existing, 2)) {
                if (!opts.f) {
                    fail(`cannot create regular file ${qa(dst)}: Permission denied`);
                    return;
                }
                vfs.unlink(dst, cwd);
                fresh = true;
            }
            let created;
            try {
                created = vfs.writeFile(dst, cwd, node.content);
            } catch (e) {
                if (!e.userQuota) {
                    throw e;
                }
                fail(nodeOrNull(vfs, dst, cwd) ? `error copying ${qa(src)} to ${qa(dst)}: ${ERRORS.EDQUOT}`
                    : `cannot create regular file ${qa(dst)}: ${ERRORS.EDQUOT}`);
                return;
            }
            if (fresh && !inheritAcl(created, created.parent, node.mode & 0o777)) {
                created.mode = node.mode & 0o777 & ~vfs.umask;
            }
            if (preserve) {
                copyAcls(created, node);
                created.mtime = node.mtime;
            }
        }
        if (opts.v) {
            ctx.out(`${qa(src)} -> ${qa(dst)}\n`);
        }
    };
    const copyTree = (src, node, dst) => {
        if (node.type !== 'dir') {
            copyFile(src, node, dst);
            return;
        }
        const existing = nodeOrNull(vfs, dst, cwd);
        let target = existing;
        if (existing && existing.type !== 'dir') {
            fail(`cannot overwrite non-directory ${qa(dst)} with directory ${qa(src)}`);
            return;
        }
        if (!existing) {
            target = vfs.mkdir(dst, cwd, 0o700);
            if (opts.v) {
                ctx.out(`${qa(src)} -> ${qa(dst)}\n`);
            }
        }
        if (!vfs.can(node, 4) || !vfs.can(node, 1)) {
            fail(`cannot access ${qa(src)}: Permission denied`);
            return;
        }
        for (const [name, child] of vfs.entries(node)) {
            ctx.shell.step();
            copyTree(join(src, name), child, join(dst, name));
        }
        if (!existing) {
            if (preserve) {
                copyAcls(target, node);
                target.mtime = node.mtime;
            } else if (!inheritAcl(target, target.parent, node.mode & 0o777)) {
                target.mode = node.mode & ~vfs.umask;
            }
        }
    };
    for (const [src, dst] of list) {
        try {
            const r = vfs.lookup(src, cwd, !recursive || src.endsWith('/'));
            if (!r.node) {
                throw new FsError('ENOENT', src);
            }
            const node = recursive && r.node.type === 'link' ? r.node : vfs.get(src, cwd);
            if (node.type === 'dir') {
                if (!recursive) {
                    fail(`-r not specified; omitting directory ${qa(src)}`);
                    continue;
                }
                const parent = vfs.lookup(dst, cwd, true).parent;
                if (inside(vfs, parent, node) || nodeOrNull(vfs, dst, cwd) === node) {
                    // GNU cp creates the target directory before it notices the loop.
                    if (!nodeOrNull(vfs, dst, cwd)) {
                        vfs.mkdir(dst, cwd, node.mode & 0o777);
                    }
                    fail(`cannot copy a directory, ${qa(src)}, into itself, ${qa(dst)}`);
                    continue;
                }
            }
            copyTree(src, node, dst);
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            if (e.code === 'EDQUOT') {
                throw e;
            }
            fail(e.path === src ? `cannot stat ${qa(src)}: ${ERRORS[e.code]}`
                : `cannot create regular file ${qa(dst)}: ${ERRORS[e.code]}`);
        }
    }
    return code;
};

/**
 * The mv command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const mv = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {
        flags: 'vnifuT',
        'long': {'--verbose': 'v', '--no-clobber': 'n', '--interactive': 'i', '--force': 'f', '--update': 'u',
            '--no-target-directory': 'T'},
    });
    if (bad) {
        ctx.err(badOption('mv', bad));
        return 1;
    }
    const vfs = ctx.vfs;
    const cwd = ctx.shell.cwd;
    const list = pairs(ctx, 'mv', operands, opts.T);
    if (!list) {
        return 1;
    }
    let code = 0;
    const fail = (text) => {
        ctx.err(`mv: ${text}\n`);
        code = 1;
    };
    for (const [src, dst] of list) {
        try {
            const node = vfs.lookup(src, cwd, false).node;
            if (!node) {
                throw new FsError('ENOENT', src);
            }
            const target = vfs.lookup(dst, cwd, false);
            if (target.node === node) {
                fail(`${qa(src)} and ${qa(dst)} are the same file`);
                continue;
            }
            if (node.type === 'dir' && inside(vfs, target.parent, node)) {
                fail(`cannot move ${qa(src)} to a subdirectory of itself, ${qa(dst)}`);
                continue;
            }
            if (target.node) {
                if (target.node.type === 'dir' && node.type !== 'dir') {
                    fail(`cannot overwrite directory ${qa(dst)} with non-directory`);
                    continue;
                }
                if (target.node.type !== 'dir' && node.type === 'dir') {
                    fail(`cannot overwrite non-directory ${qa(dst)} with directory ${qa(src)}`);
                    continue;
                }
                if (target.node.type === 'dir' && target.node.children.size) {
                    fail(`cannot overwrite ${qa(dst)}: Directory not empty`);
                    continue;
                }
                if (opts.n) {
                    fail(`not replacing ${qa(dst)}`);
                    continue;
                }
                if (opts.u && target.node.mtime >= node.mtime) {
                    continue;
                }
                if (opts.i && !opts.f && !confirm(ctx, `mv: overwrite ${qa(dst)}? `)) {
                    continue;
                }
            }
            try {
                vfs.rename(src, dst, cwd);
            } catch (e) {
                if (e instanceof FsError && e.code === 'EACCES') {
                    fail(`cannot move ${qa(src)} to ${qa(dst)}: Permission denied`);
                    continue;
                }
                throw e;
            }
            if (opts.v) {
                ctx.out(`renamed ${qa(src)} -> ${qa(dst)}\n`);
            }
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            fail(`cannot stat ${qa(src)}: ${ERRORS[e.code]}`);
        }
    }
    return code;
};

/**
 * The ln command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const ln = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {
        flags: 'sfvnT',
        'long': {'--symbolic': 's', '--force': 'f', '--verbose': 'v', '--no-dereference': 'n'},
    });
    if (bad) {
        ctx.err(badOption('ln', bad));
        return 1;
    }
    const vfs = ctx.vfs;
    const cwd = ctx.shell.cwd;
    if (!operands.length) {
        ctx.err("ln: missing file operand\nTry 'ln --help' for more information.\n");
        return 1;
    }
    let list;
    if (operands.length === 1) {
        list = [[operands[0], baseName(operands[0])]];
    } else {
        const dest = operands[operands.length - 1];
        const node = nodeOrNull(vfs, dest, cwd, !opts.n);
        const sources = operands.slice(0, -1);
        if (sources.length > 1 && (!node || node.type !== 'dir')) {
            ctx.err(`ln: target ${qa(dest)}: ${node ? 'Not a directory' : 'No such file or directory'}\n`);
            return 1;
        }
        list = node && node.type === 'dir' && !opts.T ? sources.map((s) => [s, join(dest, baseName(s))]) : [[sources[0], dest]];
    }
    let code = 0;
    for (const [target, name] of list) {
        try {
            if (!opts.s) {
                const node = vfs.get(target, cwd, false);
                if (node.type === 'dir') {
                    ctx.err(`ln: ${target}: hard link not allowed for directory\n`);
                    code = 1;
                    continue;
                }
            }
            const existing = nodeOrNull(vfs, name, cwd, false);
            if (existing && opts.f) {
                if (existing.type === 'dir') {
                    ctx.err(`ln: ${qa(name)}: cannot overwrite directory\n`);
                    code = 1;
                    continue;
                }
                vfs.unlink(name, cwd);
            }
            if (opts.s) {
                vfs.symlink(target, name, cwd);
            } else {
                vfs.link(target, name, cwd);
            }
            if (opts.v) {
                ctx.out(`${qa(name)} ${opts.s ? '->' : '=>'} ${qa(target)}\n`);
            }
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            if (e.path === target && !opts.s) {
                ctx.err(`ln: failed to access ${qa(target)}: ${ERRORS[e.code]}\n`);
            } else {
                ctx.err(`ln: failed to create ${opts.s ? 'symbolic' : 'hard'} link ${qa(name)}: ${ERRORS[e.code]}\n`);
            }
            code = 1;
        }
    }
    return code;
};

/**
 * Canonical absolute path (symbolic links resolved); null when a component other than the last is missing.
 *
 * @param {Object} vfs
 * @param {string} path
 * @param {string} cwd
 * @param {boolean} mustExist the last component must exist too
 * @returns {string|null}
 */
const canonical = (vfs, path, cwd, mustExist) => {
    try {
        const r = vfs.lookup(path, cwd, true);
        if (r.node) {
            return vfs.pathOf(r.node);
        }
        if (mustExist) {
            return null;
        }
        const dir = vfs.pathOf(r.parent);
        return dir === '/' ? `/${r.name}` : `${dir}/${r.name}`;
    } catch (e) {
        if (e instanceof FsError) {
            return null;
        }
        throw e;
    }
};

/**
 * The readlink command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const readlink = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {
        flags: 'femnqsv', 'long': {'--canonicalize': 'f', '--canonicalize-existing': 'e', '--no-newline': 'n'},
    });
    if (bad) {
        ctx.err(badOption('readlink', bad));
        return 1;
    }
    if (!operands.length) {
        ctx.err("readlink: missing operand\nTry 'readlink --help' for more information.\n");
        return 1;
    }
    let code = 0;
    const end = opts.n ? '' : '\n';
    for (const name of operands) {
        if (opts.f || opts.e || opts.m) {
            const p = canonical(ctx.vfs, name, ctx.shell.cwd, !!opts.e);
            if (p === null) {
                code = 1;
                continue;
            }
            ctx.out(p + end);
            continue;
        }
        const node = nodeOrNull(ctx.vfs, name, ctx.shell.cwd, false);
        if (!node || node.type !== 'link') {
            code = 1;
            continue;
        }
        ctx.out(node.target + end);
    }
    return code;
};

/**
 * The realpath command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const realpath = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {flags: 'emqs', 'long': {'--canonicalize-existing': 'e'}});
    if (bad) {
        ctx.err(badOption('realpath', bad));
        return 1;
    }
    if (!operands.length) {
        ctx.err("realpath: missing operand\nTry 'realpath --help' for more information.\n");
        return 1;
    }
    let code = 0;
    for (const name of operands) {
        const p = canonical(ctx.vfs, name, ctx.shell.cwd, !!opts.e);
        if (p === null) {
            if (!opts.q) {
                ctx.err(`realpath: ${name}: No such file or directory\n`);
            }
            code = 1;
            continue;
        }
        ctx.out(p + '\n');
    }
    return code;
};

/**
 * Type of a node in words, as stat %F prints it.
 *
 * @param {Object} node
 * @returns {string}
 */
const typeWords = (node) => {
    if (node.type === 'dir') {
        return 'directory';
    }
    if (node.type === 'link') {
        return 'symbolic link';
    }
    return node.content === '' ? 'regular empty file' : 'regular file';
};

/**
 * Apply a printf-like width (with - and 0 flags and a precision) to a value.
 *
 * @param {string} value
 * @param {string} flags
 * @param {string} width
 * @param {string} precision
 * @returns {string}
 */
const pad = (value, flags, width, precision) => {
    let v = precision ? value.slice(0, Number(precision)) : value;
    const w = Number(width || 0);
    if (flags.includes('-')) {
        v = v.padEnd(w);
    } else {
        v = v.padStart(w, flags.includes('0') ? '0' : ' ');
    }
    return v;
};

/**
 * Text of the stat format directives.
 *
 * @param {Object} sh
 * @param {string} name
 * @param {Object} node
 * @param {string} format
 * @returns {string}
 */
const statFormat = (sh, name, node, format) => {
    const time = (t) => `${strftime(t, '%Y-%m-%d %H:%M:%S')}.000000000 +0000`;
    const value = (d) => {
        switch (d) {
            case 'n': return name;
            case 'N': return node.type === 'link' ? `${qa(name)} -> ${qa(node.target)}` : qf(name);
            case 's': return String(sizeOf(node));
            case 'a': return (node.mode & 0o7777).toString(8);
            case 'A': return modeString(node);
            case 'F': return typeWords(node);
            case 'U': return sh.userName(node.uid);
            case 'G': return sh.groupName(node.gid);
            case 'u': return String(node.uid);
            case 'g': return String(node.gid);
            case 'h': return String(linkCount(node));
            case 'i': return String(node.ino);
            case 'b': return String(blocksOf(node) * 2);
            case 'B': return '512';
            case 'o': return '4096';
            case 'd': return '2080';
            case 'D': return '820';
            case 'x': case 'y': case 'z': case 'w': return time(node.mtime);
            case 'X': case 'Y': case 'Z': case 'W': return String(node.mtime);
            case 'f': return (node.mode | {dir: 0o40000, file: 0o100000, link: 0o120000}[node.type]).toString(16);
            case 't': case 'T': return '0';
            default: return null;
        }
    };
    return format.replace(/%([-#0 +]*)(\d*)(?:\.(\d+))?(H|L)?(.)?/g, (all, flags, width, precision, hl, d) => {
        if (d === '%') {
            return '%';
        }
        if (hl) {
            return pad(hl === 'H' ? '8' : '32', flags, width, precision);
        }
        const v = d === undefined ? null : value(d);
        return v === null ? all : pad(v, flags, width, precision);
    });
};

/**
 * Turn backslash escapes of stat --printf into characters.
 *
 * @param {string} text
 * @returns {string}
 */
const unescape = (text) => text.replace(/\\(.)/g, (m, c) => ({n: '\n', t: '\t', '\\': '\\', '"': '"'}[c] ?? m));

/**
 * The stat command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const stat = (ctx) => {
    const {opts, values, operands, bad} = getopt(ctx.args, {
        flags: 'Lt', withValue: 'cP', 'long': {'--dereference': 'L', '--format': 'c', '--printf': 'P', '--terse': 't'},
    });
    if (bad) {
        ctx.err(badOption('stat', bad));
        return 1;
    }
    if (!operands.length) {
        ctx.err("stat: missing operand\nTry 'stat --help' for more information.\n");
        return 1;
    }
    const sh = ctx.shell;
    let code = 0;
    for (const name of operands) {
        let node;
        try {
            node = ctx.vfs.get(name, sh.cwd, !!opts.L);
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            ctx.err(`stat: cannot statx ${qa(name)}: ${ERRORS[e.code]}\n`);
            code = 1;
            continue;
        }
        if (values.c) {
            ctx.out(statFormat(sh, name, node, values.c[values.c.length - 1]) + '\n');
        } else if (values.P) {
            ctx.out(statFormat(sh, name, node, unescape(values.P[values.P.length - 1])));
        } else if (opts.t) {
            ctx.out(statFormat(sh, name, node, '%n %s %b %f %u %g %D %i %h %t %T %X %Y %Z %W %o') + '\n');
        } else {
            ctx.out(statFormat(sh, name, node, '  File: %N\n  Size: %-10s\tBlocks: %-10b IO Block: %-6o %F\n' +
                'Device: %Hd,%Ld\tInode: %-11i Links: %h\nAccess: (%04a/%10.10A)  Uid: (%5u/%8U)   Gid: (%5g/%8G)\n' +
                'Access: %x\nModify: %y\nChange: %z\n Birth: %w\n'));
        }
    }
    return code;
};

/**
 * Parse the expression of find into a tree.
 *
 * @param {string[]} args
 * @param {Object} sh
 * @returns {{expr: Object|null, global: Object, action: boolean}} throws Error with the message
 */
const findParse = (args, sh) => {
    let i = 0;
    const global = {maxdepth: Infinity, mindepth: 0, depth: false};
    let action = false;
    const need = (name) => {
        if (i >= args.length) {
            throw new Error(`missing argument to \`${name}'`);
        }
        return args[i++];
    };
    const number = (name, text) => {
        const m = /^([+-]?)(\d+)([a-zA-Z]?)$/.exec(text);
        if (!m) {
            throw new Error(`invalid argument \`${text}' to \`${name}'`);
        }
        return {cmp: m[1], n: Number(m[2]), unit: m[3]};
    };
    const compare = (spec, v) => (spec.cmp === '+' ? v > spec.n : spec.cmp === '-' ? v < spec.n : v === spec.n);
    const primary = () => {
        const a = args[i++];
        switch (a) {
            case '(': {
                const e = or();
                if (args[i] !== ')') {
                    throw new Error("invalid expression; I was expecting to find a ')' somewhere but did not see one.");
                }
                i++;
                return e;
            }
            case '!': case '-not':
                return {t: 'not', e: primary()};
            case '-true': return {t: 'const', v: true};
            case '-false': return {t: 'const', v: false};
            case '-name': case '-iname': {
                const p = need(a);
                return {t: 'name', re: globRegex(globChars(p), false), i: a === '-iname', p};
            }
            case '-path': case '-ipath': case '-wholename': {
                const p = need(a);
                return {t: 'path', re: globRegex(globChars(p), false), i: a === '-ipath', p};
            }
            case '-type': {
                const v = need(a);
                if (!/^[fdlbcps](,[fdlbcps])*$/.test(v)) {
                    throw new Error(`Unknown argument to -type: ${v}`);
                }
                return {t: 'type', v: v.split(',')};
            }
            case '-size': {
                const s = number(a, need(a));
                const unit = {'': 512, b: 512, c: 1, w: 2, k: 1024, M: 1048576, G: 1073741824}[s.unit];
                if (unit === undefined) {
                    throw new Error(`invalid -size type \`${s.unit}'`);
                }
                return {t: 'size', s, unit, compare};
            }
            case '-empty': return {t: 'empty'};
            case '-newer': {
                const f = need(a);
                let ref;
                try {
                    ref = sh.vfs.get(f, sh.cwd);
                } catch (e) {
                    throw new Error(`‘${f}’: No such file or directory`);
                }
                return {t: 'newer', mtime: ref.mtime};
            }
            case '-mtime': case '-mmin': {
                const s = number(a, need(a));
                return {t: 'time', s, unit: a === '-mtime' ? 86400 : 60, compare};
            }
            case '-perm': {
                const v = need(a);
                const kind = v[0] === '-' || v[0] === '/' ? v[0] : '';
                const mode = applyMode(kind ? v.slice(1) : v, 0, false, 0);
                if (mode === null) {
                    throw new Error(`invalid mode ‘${v}’`);
                }
                return {t: 'perm', kind, mode: mode & 0o7777};
            }
            case '-user': case '-group': {
                const v = need(a);
                const table = a === '-user' ? sh.users : sh.groups;
                let id = /^\d+$/.test(v) ? Number(v) : undefined;
                if (id === undefined && table[v] !== undefined) {
                    id = a === '-user' ? table[v].uid : table[v];
                }
                if (id === undefined) {
                    throw new Error(`‘${v}’ is not the name of a known ${a === '-user' ? 'user' : 'group'}`);
                }
                return {t: a.slice(1), id};
            }
            case '-maxdepth': case '-mindepth': {
                const v = need(a);
                if (!/^\d+$/.test(v)) {
                    throw new Error(`Expected a positive decimal integer argument to ${a}, but got ‘${v}’`);
                }
                global[a.slice(1)] = Number(v);
                return {t: 'const', v: true};
            }
            case '-depth': global.depth = true; return {t: 'const', v: true};
            case '-prune': return {t: 'prune'};
            case '-print': action = true; return {t: 'print', end: '\n'};
            case '-print0': action = true; return {t: 'print', end: '\0'};
            case '-delete':
                action = true;
                global.depth = true;
                return {t: 'delete'};
            case '-printf': action = true; return {t: 'printf', f: unescape(need(a))};
            case '-exec': case '-execdir': case '-ok': {
                action = true;
                const cmd = [];
                while (i < args.length && args[i] !== ';' && !(args[i] === '+' && cmd[cmd.length - 1] === '{}')) {
                    cmd.push(args[i++]);
                }
                if (i >= args.length || !cmd.length) {
                    throw new Error(`missing argument to \`${a}'`);
                }
                const plus = args[i++] === '+';
                return {t: 'exec', cmd, plus, files: []};
            }
            case '-quit': return {t: 'quit'};
            default:
                if (a === undefined) {
                    throw new Error('expected an expression');
                }
                if (a.startsWith('-')) {
                    throw new Error(`unknown predicate \`${a}'`);
                }
                throw new Error(`paths must precede expression: \`${a}'`);
        }
    };
    const isEnd = () => i >= args.length || args[i] === ')' || args[i] === '-o' || args[i] === '-or' || args[i] === ',';
    const and = () => {
        let left = primary();
        while (!isEnd()) {
            if (args[i] === '-a' || args[i] === '-and') {
                i++;
            }
            left = {t: 'and', l: left, r: primary()};
        }
        return left;
    };
    const or = () => {
        let left = and();
        while (args[i] === '-o' || args[i] === '-or' || args[i] === ',') {
            const comma = args[i] === ',';
            i++;
            left = {t: comma ? 'comma' : 'or', l: left, r: and()};
        }
        return left;
    };
    if (!args.length) {
        return {expr: null, global, action: false};
    }
    const expr = or();
    if (i < args.length) {
        throw new Error(`unexpected extra predicate '${args[i]}'`);
    }
    return {expr, global, action};
};

/**
 * The find command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const find = (ctx) => {
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    let k = 0;
    while (k < ctx.args.length && (!/^[-(!]/.test(ctx.args[k]) || ctx.args[k] === '-')) {
        k++;
    }
    const starts = ctx.args.slice(0, k);
    let parsed;
    try {
        parsed = findParse(ctx.args.slice(k), sh);
    } catch (e) {
        ctx.err(`find: ${e.message}\n`);
        return 1;
    }
    const {global} = parsed;
    const expr = parsed.action ? parsed.expr : {t: 'and', l: parsed.expr || {t: 'const', v: true}, r: {t: 'print', end: '\n'}};
    let code = 0;
    let quit = false;
    const execs = [];
    const run = (argv) => {
        const status = sh.execArgv(argv, ctx.fds, ctx.reader);
        if (status !== 0) {
            code = 1;
        }
        return status === 0;
    };
    const evalExpr = (e, f) => {
        switch (e.t) {
            case 'and': return evalExpr(e.l, f) && evalExpr(e.r, f);
            case 'or': return evalExpr(e.l, f) || evalExpr(e.r, f);
            case 'comma': evalExpr(e.l, f); return evalExpr(e.r, f);
            case 'not': return !evalExpr(e.e, f);
            case 'const': return e.v;
            case 'name': {
                const base = f.depth === 0 ? baseName(f.path) : f.name;
                return new RegExp(e.re.source, e.i ? 'i' : '').test(base);
            }
            case 'path': return new RegExp(e.re.source, e.i ? 'i' : '').test(f.path);
            case 'type': return e.v.includes({dir: 'd', file: 'f', link: 'l'}[f.node.type]);
            case 'size': {
                const size = sizeOf(f.node);
                return e.compare(e.s, Math.ceil(size / e.unit));
            }
            case 'empty':
                return f.node.type === 'dir' ? f.node.children.size === 0 : f.node.type === 'file' && f.node.content === '';
            case 'newer': return f.node.mtime > e.mtime;
            case 'time': return e.compare(e.s, Math.floor((sh.clock - f.node.mtime) / e.unit));
            case 'perm': {
                const m = f.node.mode & 0o7777;
                if (e.kind === '-') {
                    return (m & e.mode) === e.mode;
                }
                if (e.kind === '/') {
                    return e.mode === 0 || (m & e.mode) !== 0;
                }
                return m === e.mode;
            }
            case 'user': return f.node.uid === e.id;
            case 'group': return f.node.gid === e.id;
            case 'prune': f.prune = true; return true;
            case 'quit': quit = true; return true;
            case 'print': ctx.out(f.path + e.end); return true;
            case 'printf':
                ctx.out(e.f.replace(/%([-0-9]*)([pfsmdhuUgG%])/g, (m, w, d) => pad({
                    p: f.path, f: f.depth === 0 ? baseName(f.path) : f.name, s: String(sizeOf(f.node)),
                    m: (f.node.mode & 0o7777).toString(8), d: String(f.depth),
                    h: f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '.',
                    u: sh.userName(f.node.uid), U: String(f.node.uid), g: sh.groupName(f.node.gid), G: String(f.node.gid),
                    '%': '%',
                }[d], w.startsWith('-') ? '-' : '', w.replace('-', ''), '')));
                return true;
            case 'delete':
                try {
                    if (f.node.type === 'dir') {
                        vfs.rmdir(f.path, sh.cwd);
                    } else {
                        vfs.unlink(f.path, sh.cwd);
                    }
                    return true;
                } catch (err) {
                    if (!(err instanceof FsError)) {
                        throw err;
                    }
                    ctx.err(`find: cannot delete ${qc(f.path)}: ${ERRORS[err.code]}\n`);
                    code = 1;
                    return false;
                }
            case 'exec':
                if (e.plus) {
                    e.files.push(f.path);
                    if (!execs.includes(e)) {
                        execs.push(e);
                    }
                    return true;
                }
                return run(e.cmd.map((a) => a.replace(/\{\}/g, f.path)));
            default:
                return false;
        }
    };
    const visit = (path, name, node, depth) => {
        if (quit) {
            return;
        }
        sh.step();
        const f = {path, name, node, depth, prune: false};
        const test = depth >= global.mindepth;
        if (test && !global.depth) {
            evalExpr(expr, f);
        }
        if (node.type === 'dir' && depth < global.maxdepth && !f.prune) {
            if (!vfs.can(node, 4) || !vfs.can(node, 1)) {
                ctx.err(`find: ${qc(path)}: Permission denied\n`);
                code = 1;
            } else {
                for (const [n, child] of vfs.entries(node)) {
                    visit(join(path, n), n, child, depth + 1);
                }
            }
        }
        if (test && global.depth) {
            evalExpr(expr, f);
        }
    };
    for (const start of (starts.length ? starts : ['.'])) {
        let node;
        try {
            node = vfs.get(start, sh.cwd, false);
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            ctx.err(`find: ${qc(start)}: ${ERRORS[e.code]}\n`);
            code = 1;
            continue;
        }
        if (node.type === 'link' && start.endsWith('/')) {
            node = vfs.get(start, sh.cwd);
        }
        visit(start, baseName(start), node, 0);
    }
    for (const e of execs) {
        if (e.files.length) {
            const at = e.cmd.indexOf('{}');
            run([...e.cmd.slice(0, at), ...e.files, ...e.cmd.slice(at + 1)]);
        }
    }
    return code;
};

/**
 * The chown and chgrp commands.
 *
 * @param {Object} ctx
 * @param {boolean} groupOnly chgrp
 * @returns {number}
 */
const changeOwner = (ctx, groupOnly) => {
    const cmd = groupOnly ? 'chgrp' : 'chown';
    const {opts, operands, bad} = getopt(ctx.args, {flags: 'Rvfch', 'long': {'--recursive': 'R', '--verbose': 'v'}});
    if (bad) {
        ctx.err(badOption(cmd, bad));
        return 1;
    }
    if (operands.length < 2) {
        ctx.err(`${cmd}: missing operand${operands.length ? ` after ${qa(operands[0])}` : ''}\n` +
            `Try '${cmd} --help' for more information.\n`);
        return 1;
    }
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    const spec = operands[0];
    let user = null;
    let group = null;
    const userId = (name) => (sh.users[name] ? sh.users[name].uid : (/^\d+$/.test(name) ? Number(name) : null));
    const groupId = (name) => (sh.groups[name] !== undefined ? sh.groups[name] : (/^\d+$/.test(name) ? Number(name) : null));
    if (groupOnly) {
        group = groupId(spec);
        if (group === null) {
            ctx.err(`chgrp: invalid group: ${qc(spec)}\n`);
            return 1;
        }
    } else {
        const [u, g] = spec.split(/[:.](.*)/s);
        if (u !== '') {
            user = userId(u);
            if (user === null) {
                ctx.err(`chown: invalid user: ${qc(spec)}\n`);
                return 1;
            }
        }
        if (g !== undefined && g !== '') {
            group = groupId(g);
            if (group === null) {
                ctx.err(`chown: invalid group: ${qc(spec)}\n`);
                return 1;
            }
        } else if (g === '' && user !== null) {
            group = sh.users[sh.userName(user)] ? sh.users[sh.userName(user)].gid : user;
        }
    }
    let code = 0;
    const myGroups = [vfs.gid, ...(vfs.groups || [])];
    const change = (name, node) => {
        const allowed = vfs.uid === 0 || (node.uid === vfs.uid && (user === null || user === vfs.uid) &&
            (group === null || myGroups.includes(group)));
        if (!allowed) {
            if (!opts.f) {
                ctx.err(`${cmd}: changing ${groupOnly || user === null ? 'group' : 'ownership'} of ${qa(name)}: ` +
                    'Operation not permitted\n');
            }
            code = 1;
            return;
        }
        if (user !== null) {
            node.uid = user;
        }
        if (group !== null) {
            node.gid = group;
        }
        if (opts.v) {
            ctx.out(`changed ownership of ${qa(name)}\n`);
        }
        if (opts.R && node.type === 'dir') {
            for (const [n, child] of vfs.entries(node)) {
                change(join(name, n), child);
            }
        }
    };
    for (const name of operands.slice(1)) {
        let node;
        try {
            node = vfs.get(name, sh.cwd, !opts.h);
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            ctx.err(`${cmd}: cannot access ${qa(name)}: ${ERRORS[e.code]}\n`);
            code = 1;
            continue;
        }
        change(name, node);
    }
    return code;
};

/**
 * The du command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const du = (ctx) => {
    const {opts, values, operands, bad} = getopt(ctx.args, {
        flags: 'sahckb', withValue: 'd',
        'long': {'--summarize': 's', '--all': 'a', '--human-readable': 'h', '--total': 'c', '--max-depth': 'd'},
    });
    if (bad) {
        ctx.err(badOption('du', bad));
        return 1;
    }
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    const maxDepth = opts.s ? 0 : (values.d ? Number(values.d[values.d.length - 1]) : Infinity);
    const show = (kib) => (opts.h ? human(kib * 1024) : String(kib));
    let code = 0;
    let total = 0;
    const seen = new Set();
    const walk = (path, node, depth) => {
        sh.step();
        if (seen.has(node)) {
            return 0;
        }
        seen.add(node);
        let size = blocksOf(node);
        if (node.type === 'dir') {
            if (!vfs.can(node, 4) || !vfs.can(node, 1)) {
                ctx.err(`du: cannot read directory ${qa(path)}: Permission denied\n`);
                code = 1;
            } else {
                for (const [n, child] of vfs.entries(node)) {
                    size += walk(join(path, n), child, depth + 1);
                }
            }
        }
        if (depth <= maxDepth && (node.type === 'dir' || depth === 0 || (opts.a && !opts.s))) {
            ctx.out(`${show(size)}\t${path}\n`);
        }
        return size;
    };
    for (const name of (operands.length ? operands : ['.'])) {
        let node;
        try {
            node = vfs.get(name, sh.cwd, false);
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            ctx.err(`du: cannot access ${qa(name)}: ${ERRORS[e.code]}\n`);
            code = 1;
            continue;
        }
        total += walk(name, node, 0);
    }
    if (opts.c) {
        ctx.out(`${show(total)}\ttotal\n`);
    }
    return code;
};

/**
 * The tree command (version 2.1).
 *
 * @param {Object} ctx
 * @returns {number}
 */
const tree = (ctx) => {
    const {opts, values, operands, bad} = getopt(ctx.args, {flags: 'adfFC', withValue: 'L', 'long': {'--noreport': 'N'}});
    if (bad) {
        ctx.err(`tree: Invalid argument -\`${bad.replace(/^-+/, '')}'.\nusage: tree [-acdfghilnpqrstuvxACDFJQNSUX] ` +
            '[-L level [-R]] [-H  baseHREF]\n');
        return 2;
    }
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    const level = values.L ? Number(values.L[0]) : Infinity;
    let dirs = 0;
    let files = 0;
    let out = '';
    const suffix = (node) => {
        if (!opts.F) {
            return '';
        }
        if (node.type === 'dir') {
            return '/';
        }
        return node.type === 'file' && (node.mode & 0o111) ? '*' : '';
    };
    const walk = (node, path, prefix, depth) => {
        if (depth > level) {
            return;
        }
        const items = vfs.entries(node).filter(([n, child]) => (opts.a || !n.startsWith('.')) &&
            (!opts.d || child.type === 'dir'));
        items.forEach(([n, child], idx) => {
            sh.step();
            const last = idx === items.length - 1;
            const shown = opts.f ? join(path, n) : n;
            const label = child.type === 'link' ? `${shown} -> ${child.target}` : shown + suffix(child);
            out += `${prefix}${last ? '└── ' : '├── '}${label}\n`;
            if (child.type === 'dir') {
                dirs++;
                if (!vfs.can(child, 4)) {
                    out += `${prefix}${last ? '    ' : '│   '}[error opening dir]\n`;
                } else if (depth < level) {
                    walk(child, join(path, n), prefix + (last ? '    ' : '│   '), depth + 1);
                }
            } else {
                files++;
            }
        });
    };
    let code = 0;
    for (const name of (operands.length ? operands : ['.'])) {
        let node;
        try {
            node = vfs.get(name, sh.cwd);
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            out += `${name}  [error opening dir]\n`;
            code = 2;
            continue;
        }
        out += `${name}\n`;
        if (node.type === 'dir') {
            walk(node, name, '', 1);
        }
    }
    if (!opts.N) {
        const d = `${dirs} director${dirs === 1 ? 'y' : 'ies'}`;
        out += opts.d ? `\n${d}\n` : `\n${d}, ${files} file${files === 1 ? '' : 's'}\n`;
    }
    ctx.out(out);
    return code;
};

export const fs2Commands = {
    rmdir, cp, mv, ln, readlink, realpath, stat, find, du, tree,
    chown: (ctx) => changeOwner(ctx, false),
    chgrp: (ctx) => changeOwner(ctx, true),
};

