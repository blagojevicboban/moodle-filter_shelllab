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
 * The tar command (c, x, t with f, v, z, C and g for incremental backups). The archive is stored as text in the virtual
 * file system: a marker line and the entries as JSON; its bytes are not those of a real tar file.
 *
 * @module     filter_shelllab/engine/tar-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-bitwise, no-nested-ternary */

import {FsError, ERRORS} from './vfs-lazy';
import {modeString} from './builtins_fs-lazy';
import {strftime} from './builtins_sys-lazy';
import {gitObjectId, utf8} from './sha1-lazy';

const MAGIC = 'ShellLab tar archive 1';
const GZ_MAGIC = 'ShellLab tar.gz archive 1';
/** First line of the snapshot file of --listed-incremental. */
const SNAR_MAGIC = 'ShellLab tar snapshot 1';
const USAGE = "Try 'tar --help' or 'tar --usage' for more information.\n";

/** Options with a value: letter => name. */
const VALUES = {f: 'file', C: 'dir', g: 'snar'};

/**
 * The state of the files at the last backup, from the snapshot file; an empty one for a level 0 backup.
 *
 * @param {Object} ctx
 * @param {string} path
 * @returns {Object|null} name => signature, null when the file is not a snapshot file
 */
const readSnapshot = (ctx, path) => {
    if (path === '/dev/null' || !ctx.vfs.exists(path, ctx.shell.cwd)) {
        return {};
    }
    const text = ctx.vfs.readFile(path, ctx.shell.cwd);
    if (text === '') {
        return {};
    }
    const nl = text.indexOf('\n');
    try {
        return text.slice(0, nl) === SNAR_MAGIC ? JSON.parse(text.slice(nl + 1)) : null;
    } catch (e) {
        return null;
    }
};

/**
 * What changes when a file changes.
 *
 * @param {Object} e entry of the archive
 * @returns {string}
 */
const signature = (e) => `${e.mtime}:${e.mode}:${gitObjectId('blob', utf8(e.type === 'link' ? e.target : e.content ?? ''))}`;

/**
 * Parse the arguments of tar (old style "czf", -czf, separate and long options).
 *
 * @param {string[]} args
 * @returns {{mode: string|null, file: string|null, verbose: boolean, gzip: boolean, dir: string|null, snar: string|null,
 *     names: string[], bad: string|null, modes: number}}
 */
const parseArgs = (args) => {
    const o = {mode: null, file: null, verbose: false, gzip: false, dir: null, snar: null, names: [], bad: null, modes: 0};
    const queue = [];
    const flag = (c) => {
        if ('cxt'.includes(c)) {
            o.mode = c;
            o.modes++;
        } else if (c === 'v') {
            o.verbose = true;
        } else if (c === 'z' || c === 'a') {
            o.gzip = c === 'z' || o.gzip;
        } else if (c === 'f') {
            queue.push('f');
        } else if (c === 'C') {
            queue.push('C');
        } else if (c === 'g') {
            queue.push('g');
        } else if (c === 'p' || c === 'j' || c === 'J') {
            return;
        } else {
            o.bad = o.bad || `-${c}`;
        }
    };
    let i = 0;
    if (args.length && !args[0].startsWith('-') && /^[cxtvzfCgapjJ]+$/.test(args[0])) {
        [...args[0]].forEach(flag);
        i = 1;
    }
    for (; i < args.length; i++) {
        const a = args[i];
        if (queue.length && !a.startsWith('-')) {
            const what = queue.shift();
            o[VALUES[what]] = a;
            continue;
        }
        const long = {'--create': 'c', '--extract': 'x', '--get': 'x', '--list': 't', '--verbose': 'v', '--gzip': 'z',
            '--auto-compress': 'a'};
        if (long[a]) {
            flag(long[a]);
        } else if (a.startsWith('--file=')) {
            o.file = a.slice(7);
        } else if (a === '--file') {
            queue.push('f');
        } else if (a.startsWith('--directory=')) {
            o.dir = a.slice(12);
        } else if (a === '--directory') {
            queue.push('C');
        } else if (a.startsWith('--listed-incremental=')) {
            o.snar = a.slice(21);
        } else if (a === '--listed-incremental') {
            queue.push('g');
        } else if (a.startsWith('--')) {
            o.bad = o.bad || a;
        } else if (a.startsWith('-') && a.length > 1) {
            for (let k = 1; k < a.length; k++) {
                if (VALUES[a[k]] && k + 1 < a.length) {
                    o[VALUES[a[k]]] = a.slice(k + 1);
                    break;
                }
                flag(a[k]);
            }
        } else {
            o.names.push(a);
        }
    }
    if (queue.length) {
        o.missing = queue[0];
    }
    return o;
};

/**
 * Delete a file or a directory with its content.
 *
 * @param {Object} vfs
 * @param {string} path
 * @param {Object} node
 */
const removeTree = (vfs, path, node) => {
    if (node.type !== 'dir') {
        vfs.unlink(path, '/');
        return;
    }
    for (const [n, child] of vfs.entries(node)) {
        removeTree(vfs, `${path}/${n}`, child);
    }
    vfs.rmdir(path, '/');
};

/**
 * Delete the entries of a directory that are not in a list.
 *
 * @param {Object} vfs
 * @param {Object} dir node
 * @param {string[]} keep names
 */
const removeOthers = (vfs, dir, keep) => {
    for (const [n, child] of vfs.entries(dir)) {
        if (!keep.includes(n)) {
            removeTree(vfs, `${vfs.pathOf(dir)}/${n}`, child);
        }
    }
};

/**
 * Text of a listing line of tar -tv.
 *
 * @param {Object} sh
 * @param {Object} e entry
 * @param {Object} state width of the owner and size column
 * @returns {string}
 */
const longLine = (sh, e, state) => {
    const node = {type: e.type, mode: e.mode};
    const size = String(e.type === 'file' ? new TextEncoder().encode(e.content).length : 0);
    const ug = `${e.user}/${e.group}`;
    state.width = Math.max(state.width, ug.length + 1 + size.length);
    const name = e.type === 'link' ? `${e.name} -> ${e.target}` : e.name;
    return `${modeString(node)} ${ug}${' '.repeat(state.width - ug.length - size.length)}${size} ` +
        `${strftime(e.mtime, '%Y-%m-%d %H:%M')} ${name}\n`;
};

/**
 * The tar command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
export const tar = (ctx) => {
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    const o = parseArgs(ctx.args);
    if (o.bad) {
        ctx.err(`tar: ${o.bad.startsWith('--') ? `unrecognized option '${o.bad}'` : `invalid option -- '${o.bad.slice(1)}'`}\n` +
            USAGE);
        return 2;
    }
    if (o.missing) {
        ctx.err(`tar: option requires an argument -- '${o.missing}'\n${USAGE}`);
        return 2;
    }
    if (o.modes === 0) {
        ctx.err(`tar: You must specify one of the '-Acdtrux', '--delete' or '--test-label' options\n${USAGE}`);
        return 2;
    }
    if (o.modes > 1) {
        ctx.err(`tar: You may not specify more than one '-Acdtrux', '--delete' or  '--test-label' option\n${USAGE}`);
        return 2;
    }
    let failed = false;
    if (o.mode === 'c') {
        if (!o.names.length) {
            ctx.err(`tar: Cowardly refusing to create an empty archive\n${USAGE}`);
            return 2;
        }
        if (o.file === null || o.file === '-') {
            ctx.err('tar: Refusing to write archive contents to terminal (missing -f option?)\n' +
                'tar: Error is not recoverable: exiting now\n');
            return 2;
        }
        const base = o.dir ?? sh.cwd;
        const entries = [];
        let previous = null;
        const seen = {};
        if (o.snar !== null) {
            try {
                previous = readSnapshot(ctx, o.snar);
            } catch (e) {
                if (!(e instanceof FsError)) {
                    throw e;
                }
                ctx.err(`tar: ${o.snar}: Cannot open: ${ERRORS[e.code]}\ntar: Error is not recoverable: exiting now\n`);
                return 2;
            }
            if (!previous) {
                ctx.err(`tar: ${o.snar}: Bad incremental file format\ntar: Error is not recoverable: exiting now\n`);
                return 2;
            }
        }
        let warnedSlash = false;
        const add = (path, name, node) => {
            sh.step();
            const e = {name: node.type === 'dir' ? `${name.replace(/\/+$/, '')}/` : name, type: node.type, mode: node.mode,
                mtime: node.mtime, user: sh.userName(node.uid), group: sh.groupName(node.gid)};
            if (node.type === 'file') {
                if (!vfs.can(node, 4)) {
                    ctx.err(`tar: ${name}: Cannot open: Permission denied\n`);
                    failed = true;
                    return;
                }
                e.content = node.content;
            } else if (node.type === 'link') {
                e.target = node.target;
            }
            // An incremental backup keeps every directory and the files that changed since the snapshot.
            let changed = true;
            if (previous && node.type !== 'dir') {
                seen[e.name] = signature(e);
                changed = previous[e.name] !== seen[e.name];
            }
            if (changed) {
                entries.push(e);
                if (o.verbose) {
                    ctx.out(`${e.name}\n`);
                }
            }
            if (node.type === 'dir') {
                if (!vfs.can(node, 4) || !vfs.can(node, 1)) {
                    ctx.err(`tar: ${name}: Cannot open: Permission denied\n`);
                    failed = true;
                    return;
                }
                if (previous) {
                    e.children = vfs.entries(node).map(([n]) => n);
                }
                for (const [n, child] of vfs.entries(node)) {
                    add(`${path.replace(/\/+$/, '')}/${n}`, `${name.replace(/\/+$/, '')}/${n}`, child);
                }
            }
        };
        for (const name of o.names) {
            let node;
            try {
                node = vfs.get(name, base, false);
            } catch (e) {
                if (!(e instanceof FsError)) {
                    throw e;
                }
                ctx.err(`tar: ${name}: Cannot stat: ${ERRORS[e.code]}\n`);
                failed = true;
                continue;
            }
            let stored = name;
            if (stored.startsWith('/')) {
                if (!warnedSlash) {
                    ctx.err("tar: Removing leading `/' from member names\n");
                    warnedSlash = true;
                }
                stored = stored.replace(/^\/+/, '') || '.';
            }
            add(name, stored, node);
        }
        try {
            vfs.writeFile(o.file, sh.cwd, `${o.gzip ? GZ_MAGIC : MAGIC}\n${JSON.stringify(entries)}\n`);
            if (previous && o.snar !== '/dev/null') {
                vfs.writeFile(o.snar, sh.cwd, `${SNAR_MAGIC}\n${JSON.stringify(seen)}\n`);
            }
        } catch (e) {
            if (!(e instanceof FsError) || e.code === 'EDQUOT') {
                throw e;
            }
            ctx.err(`tar: ${o.file}: Cannot open: ${ERRORS[e.code]}\ntar: Error is not recoverable: exiting now\n`);
            return 2;
        }
        if (failed) {
            ctx.err('tar: Exiting with failure status due to previous errors\n');
            return 2;
        }
        return 0;
    }

    // List or extract.
    let text;
    if (o.file === null || o.file === '-') {
        text = ctx.stdin;
    } else {
        try {
            text = vfs.readFile(o.file, sh.cwd);
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            ctx.err(`tar: ${o.file}: Cannot open: ${ERRORS[e.code]}\ntar: Error is not recoverable: exiting now\n`);
            return 2;
        }
    }
    const nl = text.indexOf('\n');
    const head = nl < 0 ? text : text.slice(0, nl);
    let entries = null;
    if (head === MAGIC || head === GZ_MAGIC) {
        try {
            entries = JSON.parse(text.slice(nl + 1));
        } catch (e) {
            entries = null;
        }
    }
    if (!entries) {
        if (o.gzip) {
            ctx.err('gzip: stdin: not in gzip format\ntar: Child returned status 1\ntar: Error is not recoverable: exiting now\n');
        } else {
            ctx.err('tar: This does not look like a tar archive\ntar: Exiting with failure status due to previous errors\n');
        }
        return 2;
    }
    const wanted = (e) => !o.names.length || o.names.some((n) => {
        const clean = n.replace(/\/+$/, '');
        return e.name === clean || e.name === `${clean}/` || e.name.startsWith(`${clean}/`);
    });
    const state = {width: 19};
    if (o.dir !== null && o.mode === 'x') {
        try {
            const d = vfs.get(o.dir, sh.cwd);
            if (d.type !== 'dir') {
                throw new FsError('ENOTDIR', o.dir);
            }
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            ctx.err(`tar: ${o.dir}: Cannot open: ${ERRORS[e.code]}\ntar: Error is not recoverable: exiting now\n`);
            return 2;
        }
    }
    const base = o.dir === null ? sh.cwd : (o.dir.startsWith('/') ? o.dir : `${sh.cwd.replace(/\/$/, '')}/${o.dir}`);
    const dirModes = [];
    for (const e of entries.filter(wanted)) {
        sh.step();
        if (o.mode === 't') {
            ctx.out(o.verbose ? longLine(sh, e, state) : `${e.name}\n`);
            continue;
        }
        if (o.verbose) {
            ctx.out(`${e.name}\n`);
        }
        const path = e.name.replace(/\/+$/, '');
        try {
            // Parents that are missing in the archive are created first.
            const parts = path.split('/');
            for (let k = 1; k < parts.length; k++) {
                const dir = parts.slice(0, k).join('/');
                if (!vfs.exists(dir, base)) {
                    vfs.mkdir(dir, base);
                }
            }
            const mode = e.mode & ~vfs.umask & 0o7777;
            if (e.type === 'dir') {
                let node = vfs.lookup(path, base, false).node;
                if (!node) {
                    node = vfs.mkdir(path, base, 0o700);
                }
                // Restoring an incremental backup deletes what was gone when it was made.
                if (o.snar !== null && Array.isArray(e.children)) {
                    removeOthers(vfs, node, e.children);
                }
                dirModes.push([node, mode, e.mtime]);
            } else if (e.type === 'link') {
                if (vfs.exists(path, base, false)) {
                    vfs.unlink(path, base);
                }
                vfs.symlink(e.target, path, base);
            } else {
                const existing = vfs.lookup(path, base, false).node;
                if (existing && existing.type === 'link') {
                    vfs.unlink(path, base);
                }
                const node = vfs.writeFile(path, base, e.content);
                node.mode = mode;
                node.mtime = e.mtime;
            }
        } catch (err) {
            if (!(err instanceof FsError) || err.code === 'EDQUOT') {
                throw err;
            }
            ctx.err(`tar: ${path}: Cannot open: ${ERRORS[err.code]}\n`);
            failed = true;
        }
    }
    for (const [node, mode, mtime] of dirModes) {
        node.mode = mode;
        node.mtime = mtime;
    }
    if (o.names.length) {
        for (const n of o.names) {
            const clean = n.replace(/\/+$/, '');
            if (!entries.some((e) => e.name.replace(/\/+$/, '') === clean || e.name.startsWith(`${clean}/`))) {
                ctx.err(`tar: ${n}: Not found in archive\n`);
                failed = true;
            }
        }
    }
    if (failed) {
        ctx.err('tar: Exiting with failure status due to previous errors\n');
        return 2;
    }
    return 0;
};
