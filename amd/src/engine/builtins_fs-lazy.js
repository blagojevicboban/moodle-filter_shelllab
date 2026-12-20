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
 * File system commands: ls, mkdir, touch, chmod, rm.
 *
 * Output and messages follow GNU coreutils 9 in the C.UTF-8 locale.
 *
 * @module     filter_shelllab/engine/builtins_fs-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, max-depth, no-bitwise */

import {FsError, ERRORS, byteLength, normalizePath} from './vfs-lazy';
import {getopt, badOption, qa, qc} from './common-lazy';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Permission string like -rwxr-xr-x.
 *
 * @param {Object} node
 * @returns {string}
 */
export const modeString = (node) => {
    const type = {dir: 'd', file: '-', link: 'l'}[node.type];
    const m = node.mode;
    const bit = (mask, c) => ((m & mask) ? c : '-');
    const special = (x, s, lower, upper) => {
        if (m & s) {
            return (m & x) ? lower : upper;
        }
        return (m & x) ? 'x' : '-';
    };
    return type + bit(0o400, 'r') + bit(0o200, 'w') + special(0o100, 0o4000, 's', 'S') +
        bit(0o040, 'r') + bit(0o020, 'w') + special(0o010, 0o2000, 's', 'S') +
        bit(0o004, 'r') + bit(0o002, 'w') + special(0o001, 0o1000, 't', 'T');
};

/**
 * Link count of a node as ls -l and stat show it.
 *
 * @param {Object} node
 * @returns {number}
 */
export const linkCount = (node) => (node.type === 'dir'
    ? 2 + [...node.children.values()].filter((c) => c.type === 'dir').length : node.nlink || 1);

/**
 * Colour of a name in the default colours of GNU ls (dircolors without LS_COLORS).
 *
 * @param {Object} node
 * @returns {string} SGR code or ''
 */
export const lsColor = (node) => {
    if (node.type === 'dir') {
        if ((node.mode & 0o1002) === 0o1002) {
            return '30;42';
        }
        if (node.mode & 0o002) {
            return '34;42';
        }
        return (node.mode & 0o1000) ? '37;44' : '01;34';
    }
    if (node.type === 'link') {
        return '01;36';
    }
    if (node.mode & 0o4000) {
        return '37;41';
    }
    if (node.mode & 0o2000) {
        return '30;43';
    }
    return (node.mode & 0o111) ? '01;32' : '';
};

/**
 * Should a command colour its output: --color=always, or auto on a terminal.
 *
 * @param {Object} ctx
 * @param {string|null} when value of --color (null when not given)
 * @param {boolean} needTerm GNU ls colours only when TERM is set
 * @returns {boolean}
 */
export const useColor = (ctx, when, needTerm) => {
    if (when === null || when === 'never' || when === 'no' || when === 'none') {
        return false;
    }
    if (needTerm && !ctx.env.TERM) {
        return false;
    }
    if (when === 'always' || when === 'yes' || when === 'force' || when === '') {
        return true;
    }
    return ctx.shell.tty && ctx.fds[1].kind === 'term' && ctx.env.TERM !== 'dumb';
};

/**
 * Take --color, --color=WHEN and --colour out of the arguments.
 *
 * @param {string[]} args
 * @returns {{args: string[], when: string|null}}
 */
export const colorOption = (args) => {
    let when = null;
    const rest = [];
    for (const a of args) {
        const m = /^--colou?r(?:=(.*))?$/.exec(a);
        if (m) {
            when = m[1] ?? '';
        } else {
            rest.push(a);
        }
    }
    return {args: rest, when};
};

/**
 * Size of a node as ls -l shows it.
 *
 * @param {Object} node
 * @returns {number}
 */
export const sizeOf = (node) => {
    if (node.type === 'dir') {
        return 4096;
    }
    if (node.type === 'link') {
        return byteLength(node.target);
    }
    return byteLength(node.content);
};

/**
 * Disk blocks of a node in KiB (4 KiB blocks, like ext4).
 *
 * @param {Object} node
 * @returns {number}
 */
export const blocksOf = (node) => {
    if (node.type === 'link') {
        return 0;
    }
    return Math.ceil(sizeOf(node) / 4096) * 4;
};

/**
 * Human readable size like ls -h (rounded up).
 *
 * @param {number} n bytes
 * @returns {string}
 */
export const human = (n) => {
    if (n < 1024) {
        return String(n);
    }
    const units = ['K', 'M', 'G', 'T'];
    let v = n;
    let u = -1;
    do {
        v /= 1024;
        u++;
    } while (v >= 1024 && u < units.length - 1);
    if (v < 10) {
        const r = Math.ceil(v * 10) / 10;
        return r >= 10 ? `10${units[u]}` : `${r.toFixed(1)}${units[u]}`;
    }
    return `${Math.ceil(v)}${units[u]}`;
};

/**
 * Date column of ls -l.
 *
 * @param {number} t seconds
 * @param {number} now seconds
 * @returns {string}
 */
const lsDate = (t, now) => {
    const d = new Date(t * 1000);
    const mon = MONTHS[d.getUTCMonth()];
    const day = String(d.getUTCDate()).padStart(2, ' ');
    const recent = now - t < 15778476 && t <= now + 60;
    if (recent) {
        const hh = String(d.getUTCHours()).padStart(2, '0');
        const mm = String(d.getUTCMinutes()).padStart(2, '0');
        return `${mon} ${day} ${hh}:${mm}`;
    }
    return `${mon} ${day}  ${d.getUTCFullYear()}`;
};

/**
 * Lay out names in columns like ls on a terminal (vertical order).
 *
 * @param {string[]} names
 * @param {number} width
 * @param {string[]} [plain] the names without colour codes, for the widths
 * @returns {string}
 */
const columns = (names, width, plain = names) => {
    if (names.length === 0) {
        return '';
    }
    const lens = plain.map((n) => [...n].length);
    for (let cols = Math.min(names.length, Math.max(1, Math.floor(width / 3))); cols >= 1; cols--) {
        const rows = Math.ceil(names.length / cols);
        const widths = [];
        for (let c = 0; c < cols; c++) {
            const slice = lens.slice(c * rows, (c + 1) * rows);
            widths.push(slice.length ? Math.max(...slice) + 2 : 0);
        }
        // GNU ls counts two spaces after every column, the last one too.
        const total = widths.reduce((a, b) => a + b, 0);
        if (total <= width || cols === 1) {
            let out = '';
            for (let r = 0; r < rows; r++) {
                let line = '';
                let pos = 0;
                for (let c = 0; c < cols; c++) {
                    const i = c * rows + r;
                    if (i >= names.length) {
                        continue;
                    }
                    line += names[i];
                    pos += lens[i];
                    if ((c + 1) * rows + r >= names.length) {
                        continue;
                    }
                    // Padding like GNU ls with tab size 8: tabs where they fit, then spaces.
                    const target = pos + widths[c] - lens[i];
                    while (pos < target) {
                        if (Math.floor(target / 8) > Math.floor((pos + 1) / 8)) {
                            line += '\t';
                            pos += 8 - (pos % 8);
                        } else {
                            line += ' ';
                            pos++;
                        }
                    }
                }
                out += line + '\n';
            }
            return out;
        }
    }
    return names.join('\n') + '\n';
};

/**
 * The ls command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const ls = (ctx) => {
    const color = colorOption(ctx.args);
    const {opts, operands, bad} = getopt(color.args, {
        flags: 'aAlhdR1F',
        'long': {'--all': 'a', '--almost-all': 'A', '--human-readable': 'h', '--directory': 'd', '--recursive': 'R'},
    });
    if (bad) {
        ctx.err(badOption('ls', bad));
        return 2;
    }
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    let code = 0;
    const long = !!opts.l;
    const oneLine = opts['1'] || !sh.tty;
    const files = [];
    const dirs = [];
    const targets = operands.length ? operands : ['.'];
    for (const name of targets) {
        let node;
        try {
            node = vfs.get(name, sh.cwd, !(long || opts.d) || name.endsWith('/'));
        } catch (e) {
            if (e instanceof FsError) {
                ctx.err(`ls: cannot access ${qa(name)}: ${ERRORS[e.code]}\n`);
                code = 2;
                continue;
            }
            throw e;
        }
        if (node.type === 'dir' && !opts.d) {
            dirs.push([name, node]);
        } else {
            files.push([name, node]);
        }
    }
    const colored = useColor(ctx, color.when, true);
    let usedColor = false;
    const paint = (name, node) => {
        const code = colored && node ? lsColor(node) : '';
        if (!code) {
            return name;
        }
        const reset = usedColor ? '' : '[0m';
        usedColor = true;
        return `${reset}[${code}m${name}[0m`;
    };
    const target = (node, dirNode) => {
        try {
            return vfs.lookup(node.target, vfs.pathOf(dirNode), true).node;
        } catch (e) {
            return null;
        }
    };
    const classify = (node) => {
        if (!opts.F) {
            return '';
        }
        if (node.type === 'dir') {
            return '/';
        }
        if (node.type === 'link') {
            return '@';
        }
        return (node.mode & 0o111) ? '*' : '';
    };
    const render = (items, withTotal) => {
        if (!long) {
            const plain = items.map(([n, node]) => n + classify(node));
            const names = items.map(([n, node]) => paint(n, node) + classify(node));
            return oneLine ? names.map((n) => n + '\n').join('') : columns(names, sh.columns, plain);
        }
        // GNU ls marks an ACL with '+' and then pads the mode of the other entries with a space.
        const anyAcl = items.some(([, node]) => node.acl || node.dacl);
        const mark = (node) => (node.acl || node.dacl ? '+' : ' ');
        const aclMark = (node) => (anyAcl ? mark(node) : '');
        const rows = items.map(([n, node]) => {
            const nlink = linkCount(node);
            const size = opts.h ? human(sizeOf(node)) : String(sizeOf(node));
            const name = node.type === 'link' ? `${paint(n, node)} -> ${paint(node.target, target(node, node.parent))}`
                : paint(n, node) + classify(node);
            return [modeString(node) + aclMark(node), String(nlink), sh.userName(node.uid), sh.groupName(node.gid), size,
                lsDate(node.mtime, sh.clock), name];
        });
        const w = [1, 2, 3, 4].map((c) => Math.max(0, ...rows.map((r) => r[c].length)));
        let out = '';
        if (withTotal) {
            const total = items.reduce((s, [, node]) => s + blocksOf(node), 0);
            out += `total ${opts.h ? human(total * 1024) : total}\n`;
        }
        for (const r of rows) {
            out += `${r[0]} ${r[1].padStart(w[0])} ${r[2].padEnd(w[1])} ${r[3].padEnd(w[2])} ${r[4].padStart(w[3])} ` +
                `${r[5]} ${r[6]}\n`;
        }
        return out;
    };
    const listDir = (node) => {
        const items = [];
        if (opts.a) {
            items.push(['.', node], ['..', node.parent]);
        }
        for (const [n, child] of vfs.entries(node)) {
            if (n.startsWith('.') && !opts.a && !opts.A) {
                continue;
            }
            items.push([n, child]);
        }
        return items;
    };
    const sortNames = (list) => list.sort((x, y) => Number(x[0] > y[0]) - Number(x[0] < y[0]));
    sortNames(files);
    sortNames(dirs);
    let out = render(files, false);
    const showHeaders = files.length + dirs.length > 1 || opts.R || code !== 0;
    let first = files.length === 0;
    const visit = (name, node) => {
        if (!vfs.can(node, 4)) {
            ctx.err(`ls: cannot open directory ${qa(name)}: Permission denied\n`);
            code = 2;
            return;
        }
        const items = listDir(node);
        out += (first ? '' : '\n') + (showHeaders ? `${name}:\n` : '') + render(items, true);
        first = false;
        if (opts.R) {
            for (const [n, child] of items) {
                if (child.type === 'dir' && n !== '.' && n !== '..') {
                    visit(name.endsWith('/') ? name + n : `${name}/${n}`, child);
                }
            }
        }
    };
    for (const [name, node] of dirs) {
        visit(name, node);
    }
    ctx.out(out);
    return code;
};

/**
 * The mkdir command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const mkdir = (ctx) => {
    const {opts, values, operands, bad} = getopt(ctx.args, {flags: 'pv', withValue: 'm', 'long': {'--parents': 'p'}});
    if (bad) {
        ctx.err(badOption('mkdir', bad));
        return 1;
    }
    if (!operands.length) {
        ctx.err("mkdir: missing operand\nTry 'mkdir --help' for more information.\n");
        return 1;
    }
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    const mode = values.m ? parseInt(values.m[0], 8) : 0o777;
    let code = 0;
    for (const name of operands) {
        try {
            if (opts.p) {
                const parts = name.split('/');
                let path = name.startsWith('/') ? '' : '';
                for (let i = 0; i < parts.length; i++) {
                    if (parts[i] === '' && i > 0) {
                        continue;
                    }
                    path = i === 0 ? parts[0] : `${path}/${parts[i]}`;
                    if (path === '' || parts[i] === '.' || parts[i] === '..') {
                        continue;
                    }
                    let existing = null;
                    try {
                        existing = vfs.lookup(path, sh.cwd, true).node;
                    } catch (e) {
                        if (!(e instanceof FsError)) {
                            throw e;
                        }
                        throw new FsError(e.code, name);
                    }
                    if (existing) {
                        if (existing.type !== 'dir') {
                            // GNU mkdir -p names the component that is in the way.
                            const err = new FsError(i === parts.length - 1 ? 'EEXIST' : 'ENOTDIR', path);
                            err.shown = path;
                            throw err;
                        }
                        continue;
                    }
                    const node = vfs.mkdir(path, sh.cwd, i === parts.length - 1 ? mode : 0o777);
                    if (i === parts.length - 1 && values.m) {
                        node.mode = mode;
                    }
                    if (opts.v) {
                        ctx.out(`mkdir: created directory ${qa(path)}\n`);
                    }
                }
            } else {
                const node = vfs.mkdir(name, sh.cwd, mode);
                if (values.m) {
                    node.mode = mode;
                }
                if (opts.v) {
                    ctx.out(`mkdir: created directory ${qa(name)}\n`);
                }
            }
        } catch (e) {
            if (e instanceof FsError) {
                ctx.err(`mkdir: cannot create directory ${qc(e.shown || name)}: ${ERRORS[e.code]}\n`);
                code = 1;
                continue;
            }
            throw e;
        }
    }
    return code;
};

/**
 * The touch command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const touch = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {flags: 'c', 'long': {'--no-create': 'c'}});
    if (bad) {
        ctx.err(badOption('touch', bad));
        return 1;
    }
    if (!operands.length) {
        ctx.err("touch: missing file operand\nTry 'touch --help' for more information.\n");
        return 1;
    }
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    let code = 0;
    for (const name of operands) {
        let existed = false;
        try {
            const r = vfs.lookup(name, sh.cwd, true);
            existed = !!r.node;
            if (r.node) {
                if (r.node.uid !== vfs.uid && vfs.uid !== 0 && !vfs.can(r.node, 2)) {
                    throw new FsError('EACCES', name);
                }
                r.node.mtime = sh.clock;
            } else if (!opts.c) {
                vfs.writeFile(name, sh.cwd, '', true);
            }
        } catch (e) {
            if (e instanceof FsError) {
                const verb = existed ? 'setting times of' : 'cannot touch';
                ctx.err(`touch: ${verb} ${qa(name)}: ${ERRORS[e.code]}\n`);
                code = 1;
                continue;
            }
            throw e;
        }
    }
    return code;
};

/**
 * Apply a chmod mode (octal or symbolic) to permission bits.
 *
 * @param {string} spec
 * @param {number} mode current bits
 * @param {boolean} isDir
 * @param {number} umask
 * @returns {number|null} new bits, null when the mode is invalid
 */
export const applyMode = (spec, mode, isDir, umask) => {
    if (/^[0-7]{1,4}$/.test(spec)) {
        const v = parseInt(spec, 8);
        // GNU chmod keeps the set-group-id bit of directories for numeric modes with fewer than five digits.
        return isDir && spec.length < 4 ? (v | (mode & 0o6000)) : v;
    }
    let result = mode;
    for (const clause of spec.split(',')) {
        const m = /^([ugoa]*)((?:[-+=](?:[ugo]|[rwxXst]*))+)$/.exec(clause);
        if (!m) {
            return null;
        }
        const who = m[1] || '';
        let mask = 0;
        for (const w of who || 'a') {
            mask |= {u: 0o4700, g: 0o2070, o: 0o1007, a: 0o7777}[w];
        }
        const masked = who === '' ? ~umask : 0o7777;
        for (const [, op, perms] of m[2].matchAll(/([-+=])([ugo]|[rwxXst]*)/g)) {
            let bits = 0;
            if (/^[ugo]$/.test(perms)) {
                const shift = {u: 6, g: 3, o: 0}[perms];
                const p = (result >> shift) & 7;
                bits = (p << 6) | (p << 3) | p;
            } else {
                for (const p of perms) {
                    if (p === 'r') {
                        bits |= 0o444;
                    } else if (p === 'w') {
                        bits |= 0o222;
                    } else if (p === 'x') {
                        bits |= 0o111;
                    } else if (p === 'X') {
                        if (isDir || (result & 0o111)) {
                            bits |= 0o111;
                        }
                    } else if (p === 's') {
                        bits |= 0o6000;
                    } else if (p === 't') {
                        bits |= 0o1000;
                    }
                }
            }
            bits &= mask & masked;
            if (op === '+') {
                result |= bits;
            } else if (op === '-') {
                result &= ~bits;
            } else {
                result = (result & ~(mask & 0o7777)) | bits;
            }
        }
    }
    return result;
};

/**
 * The chmod command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const chmod = (ctx) => {
    const args = ctx.args.slice();
    let recursive = false;
    let verbose = false;
    const rest = [];
    for (const a of args) {
        if (a === '-R' || a === '--recursive') {
            recursive = true;
        } else if (a === '-v') {
            verbose = true;
        } else {
            rest.push(a);
        }
    }
    if (rest.length === 0) {
        ctx.err("chmod: missing operand\nTry 'chmod --help' for more information.\n");
        return 1;
    }
    const spec = rest[0];
    const operands = rest.slice(1);
    if (operands.length === 0) {
        ctx.err(`chmod: missing operand after ${qc(spec)}\nTry 'chmod --help' for more information.\n`);
        return 1;
    }
    if (applyMode(spec, 0, false, 0) === null) {
        ctx.err(`chmod: invalid mode: ${qc(spec)}\nTry 'chmod --help' for more information.\n`);
        return 1;
    }
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    let code = 0;
    const change = (name, node) => {
        if (vfs.uid !== 0 && node.uid !== vfs.uid) {
            ctx.err(`chmod: changing permissions of ${qa(name)}: Operation not permitted\n`);
            code = 1;
            return;
        }
        const before = node.mode;
        node.mode = applyMode(spec, node.mode, node.type === 'dir', vfs.umask);
        if (verbose) {
            ctx.out(`mode of ${qa(name)} changed from ${before.toString(8).padStart(4, '0')} to ` +
                `${node.mode.toString(8).padStart(4, '0')}\n`);
        }
        if (recursive && node.type === 'dir') {
            for (const [n, child] of vfs.entries(node)) {
                if (child.type !== 'link') {
                    change(`${name.replace(/\/$/, '')}/${n}`, child);
                }
            }
        }
    };
    for (const name of operands) {
        let node;
        try {
            node = vfs.get(name, sh.cwd);
        } catch (e) {
            if (e instanceof FsError) {
                ctx.err(`chmod: cannot access ${qa(name)}: ${ERRORS[e.code]}\n`);
                code = 1;
                continue;
            }
            throw e;
        }
        change(name, node);
    }
    return code;
};

/**
 * The rm command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const rm = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {
        flags: 'rRfivd',
        'long': {'--recursive': 'r', '--force': 'f', '--verbose': 'v', '--dir': 'd'},
    });
    if (bad) {
        ctx.err(badOption('rm', bad));
        return 1;
    }
    const recursive = opts.r || opts.R;
    if (!operands.length) {
        if (opts.f) {
            return 0;
        }
        ctx.err("rm: missing operand\nTry 'rm --help' for more information.\n");
        return 1;
    }
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    let code = 0;
    const removeTree = (path, display) => {
        const r = vfs.lookup(path, sh.cwd, false);
        const node = r.node;
        if (node.type === 'dir') {
            if (!vfs.can(node, 2) || !vfs.can(node, 1)) {
                if (node.children.size) {
                    throw new FsError('EACCES', display);
                }
            }
            for (const [n] of vfs.entries(node)) {
                removeTree(`${path}/${n}`, `${display.replace(/\/$/, '')}/${n}`);
            }
            vfs.rmdir(path, sh.cwd);
        } else {
            vfs.unlink(path, sh.cwd);
        }
        if (opts.v) {
            ctx.out(`removed ${node.type === 'dir' ? 'directory ' : ''}${qa(display)}\n`);
        }
    };
    for (const name of operands) {
        const base = name.replace(/\/+$/, '').split('/').pop();
        if (recursive && (base === '.' || base === '..')) {
            ctx.err(`rm: refusing to remove '.' or '..' directory: skipping ${qa(name)}\n`);
            code = 1;
            continue;
        }
        if (recursive && normalizePath(name, sh.cwd) === '/') {
            ctx.err("rm: it is dangerous to operate recursively on '/'\n" +
                'rm: use --no-preserve-root to override this failsafe\n');
            code = 1;
            continue;
        }
        try {
            const r = vfs.lookup(name, sh.cwd, false);
            if (!r.node) {
                if (opts.f) {
                    continue;
                }
                throw new FsError('ENOENT', name);
            }
            if (r.node.type === 'dir') {
                if (!recursive) {
                    if (opts.d) {
                        vfs.rmdir(name, sh.cwd);
                        continue;
                    }
                    throw new FsError('EISDIR', name);
                }
                removeTree(name, name);
            } else {
                vfs.unlink(name, sh.cwd);
                if (opts.v) {
                    ctx.out(`removed ${qa(name)}\n`);
                }
            }
        } catch (e) {
            if (e instanceof FsError) {
                ctx.err(`rm: cannot remove ${qa(e.path || name)}: ${ERRORS[e.code]}\n`);
                code = 1;
                continue;
            }
            throw e;
        }
    }
    return code;
};

export const fsCommands = {ls, mkdir, touch, chmod, rm};
