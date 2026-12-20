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
 * Local copies with rsync 3.2.7: -a, -r, -l, -p, -t, -u, -n, -v, -i, -q, --delete and --exclude.
 *
 * Files are compared by size and modification time, as the quick check of rsync does. The byte counts of the -v summary
 * are estimates: the engine has no transfer protocol. Owners and groups are not changed.
 *
 * @module     filter_shelllab/engine/rsync-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-bitwise */

import {FsError, ERRORS, normalizePath, compareBytes} from './vfs-lazy';
import {utf8} from './sha1-lazy';
import {getopt} from './common-lazy';

const USAGE = 'Usage: rsync [-arlptunviq] [--delete] [--exclude=PATTERN] SRC [SRC]... DEST\n';

/**
 * A regular expression for an exclude pattern.
 *
 * @param {string} pattern
 * @returns {{re: RegExp, dirOnly: boolean}}
 */
const excludeRule = (pattern) => {
    const dirOnly = pattern.length > 1 && pattern.endsWith('/');
    let body = dirOnly ? pattern.slice(0, -1) : pattern;
    const anchored = body.startsWith('/');
    body = anchored ? body.slice(1) : body;
    const source = body.replace(/\*\*|\*|\?|\[[^\]]*\]|[.+^${}()|\\[\]]/g, (t) => {
        if (t === '**') {
            return '.*';
        }
        if (t === '*') {
            return '[^/]*';
        }
        if (t === '?') {
            return '[^/]';
        }
        return t.length > 1 ? t.replace(/^\[!/, '[^') : `\\${t}`;
    });
    return {re: new RegExp(`${anchored ? '^' : '(^|/)'}${source}$`), dirOnly};
};

/**
 * Names of a directory in the order of rsync: other entries first, then directories, each sorted bytewise.
 *
 * @param {Array<[string, Object]>} list
 * @returns {Array<[string, Object]>}
 */
const rsyncOrder = (list) => list.slice().sort((a, b) => {
    const dirs = Number(a[1].type === 'dir') - Number(b[1].type === 'dir');
    return dirs || compareBytes(a[0], b[0]);
});

const join = (dir, name) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`);

/** One run of rsync. */
class Transfer {
    /**
     * @param {Object} ctx
     * @param {Object} opts
     * @param {Object[]} rules exclude rules
     */
    constructor(ctx, opts, rules) {
        this.ctx = ctx;
        this.vfs = ctx.vfs;
        this.cwd = ctx.shell.cwd;
        this.opts = opts;
        this.rules = rules;
        this.total = 0;
        this.sent = 80;
        this.received = 35;
        this.failed = false;
    }

    /**
     * The node at a path without following a final link, or null.
     *
     * @param {string} path
     * @returns {Object|null}
     */
    node(path) {
        try {
            return this.vfs.get(path, this.cwd, false);
        } catch (e) {
            if (e instanceof FsError) {
                return null;
            }
            throw e;
        }
    }

    /**
     * Whether a path inside the transfer is excluded.
     *
     * @param {string} rel
     * @param {Object} node
     * @returns {boolean}
     */
    excluded(rel, node) {
        return this.rules.some((r) => (!r.dirOnly || node.type === 'dir') && r.re.test(rel));
    }

    /**
     * Print the line of a change: the itemized form with -i, the name with -v.
     *
     * @param {string} code of -i
     * @param {string} name
     * @param {boolean} [attributesOnly] -v does not list these
     */
    report(code, name, attributesOnly = false) {
        if (this.opts.i) {
            this.ctx.out(`${code} ${name}\n`);
        } else if (this.opts.v && !attributesOnly) {
            this.ctx.out(`${name}\n`);
        }
        this.sent += name.length + 20;
    }

    /**
     * Run a change of the destination, printing the error of the file system.
     *
     * @param {string} path
     * @param {Function} change
     */
    apply(path, change) {
        if (this.opts.n) {
            return;
        }
        try {
            change();
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            const full = normalizePath(path, this.cwd);
            this.ctx.err(`rsync: [receiver] write failed on "${full}": ${ERRORS[e.code]}\n`);
            this.failed = true;
        }
    }

    /**
     * The attribute letters of -i for an existing entry.
     *
     * @param {Object} src
     * @param {Object} dst
     * @param {boolean} content the content is transferred
     * @returns {{size: string, time: string, perms: string}}
     */
    changes(src, dst, content) {
        const newTime = src.mtime !== dst.mtime;
        let time = '.';
        if (this.opts.t && newTime) {
            time = 't';
        } else if (!this.opts.t && content) {
            time = 'T';
        }
        return {
            size: content && src.type === 'file' && utf8(src.content).length !== utf8(dst.content).length ? 's' : '.',
            time,
            perms: this.opts.p && src.mode !== dst.mode ? 'p' : '.',
        };
    }

    /**
     * Copy a file.
     *
     * @param {Object} src
     * @param {string} path destination
     * @param {string} name shown
     */
    file(src, path, name) {
        const dst = this.node(path);
        const size = utf8(src.content).length;
        this.total += size;
        if (dst && dst.type === 'dir') {
            this.ctx.err(`could not make way for new regular file: ${name}\n`);
            this.failed = true;
            return;
        }
        const same = dst && dst.type === 'file' && utf8(dst.content).length === size && dst.mtime === src.mtime;
        if (dst && this.opts.u && dst.mtime > src.mtime) {
            return;
        }
        if (same) {
            if (this.opts.p && src.mode !== dst.mode) {
                this.report('.f...p.....', name, true);
                this.apply(path, () => {
                    dst.mode = src.mode;
                });
            }
            return;
        }
        if (!this.vfs.can(src, 4)) {
            this.ctx.err(`rsync: [sender] send_files failed to open "${name}": Permission denied (13)\n`);
            this.failed = true;
            return;
        }
        if (dst && dst.type === 'file') {
            const c = this.changes(src, dst, true);
            this.report(`>f.${c.size}${c.time}${c.perms}.....`, name);
        } else {
            this.report('>f+++++++++', name);
        }
        this.received += 15;
        this.sent += size;
        this.apply(path, () => {
            if (dst && dst.type !== 'file') {
                this.vfs.unlink(path, this.cwd);
            }
            const fresh = !dst || dst.type !== 'file';
            const made = this.vfs.writeFile(path, this.cwd, src.content);
            if (this.opts.p) {
                made.mode = src.mode;
            } else if (fresh) {
                made.mode = src.mode & 0o777 & ~this.vfs.umask;
            }
            made.mtime = this.opts.t ? src.mtime : this.ctx.shell.clock;
        });
    }

    /**
     * Copy a symbolic link (-l).
     *
     * @param {Object} src
     * @param {string} path
     * @param {string} name
     */
    link(src, path, name) {
        if (!this.opts.l) {
            this.ctx.out(`skipping non-regular file "${name}"\n`);
            return;
        }
        this.total += utf8(src.target).length;
        const dst = this.node(path);
        if (dst && dst.type === 'link' && dst.target === src.target) {
            return;
        }
        this.report(dst && dst.type === 'link' ? 'cLc........' : 'cL+++++++++', `${name} -> ${src.target}`);
        this.apply(path, () => {
            if (dst) {
                this.vfs.unlink(path, this.cwd);
            }
            const made = this.vfs.symlink(src.target, path, this.cwd);
            if (this.opts.t) {
                made.mtime = src.mtime;
            }
        });
    }

    /**
     * Remove a destination entry that the source does not have (--delete), contents first.
     *
     * @param {Object} node
     * @param {string} path
     * @param {string} rel
     */
    remove(node, path, rel) {
        this.ctx.shell.step();
        if (node.type === 'dir') {
            for (const [name, child] of rsyncOrder(this.vfs.entries(node)).reverse()) {
                this.remove(child, join(path, name), `${rel}/${name}`);
            }
        }
        const shown = node.type === 'dir' ? `${rel}/` : rel;
        if (this.opts.i) {
            this.ctx.out(`*deleting   ${shown}\n`);
        } else if (this.opts.v) {
            this.ctx.out(`deleting ${shown}\n`);
        }
        this.apply(path, () => (node.type === 'dir' ? this.vfs.rmdir(path, this.cwd) : this.vfs.unlink(path, this.cwd)));
    }

    /**
     * Copy a directory: make it, delete what is extra, then copy the entries.
     *
     * @param {Object[]} sources entries as [name, node] of the contents
     * @param {Object|null} src the source directory, null when several operands are merged
     * @param {string} path destination
     * @param {string} rel path inside the transfer, empty for the destination itself
     */
    directory(sources, src, path, rel) {
        const dst = this.node(path);
        const name = rel ? `${rel}/` : './';
        const wanted = rsyncOrder(sources.filter(([n, node]) => !this.excluded(rel ? `${rel}/${n}` : n, node)));
        if (dst && dst.type !== 'dir') {
            this.apply(path, () => this.vfs.unlink(path, this.cwd));
        }
        const exists = dst && dst.type === 'dir';
        if (exists && this.opts.del) {
            const keep = new Set(sources.map(([n]) => n));
            for (const [n, node] of rsyncOrder(this.vfs.entries(dst)).reverse()) {
                const inner = rel ? `${rel}/${n}` : n;
                if (!keep.has(n) && !this.excluded(inner, node)) {
                    this.remove(node, join(path, n), inner);
                }
            }
        }
        if (src) {
            if (!exists) {
                this.report('cd+++++++++', name);
            } else {
                const c = this.changes(src, dst, false);
                if (c.time !== '.' || c.perms !== '.') {
                    this.report(`.d..${c.time}${c.perms}.....`, name, c.time === '.');
                }
            }
        }
        if (!exists) {
            this.apply(path, () => this.vfs.mkdir(path, this.cwd, 0o700));
        }
        for (const [n, node] of wanted) {
            this.ctx.shell.step();
            this.entry(node, join(path, n), rel ? `${rel}/${n}` : n);
        }
        if (src) {
            this.apply(path, () => {
                const made = this.vfs.get(path, this.cwd, false);
                if (this.opts.p) {
                    made.mode = src.mode;
                } else if (!exists) {
                    made.mode = src.mode & 0o777 & ~this.vfs.umask;
                }
                if (this.opts.t) {
                    made.mtime = src.mtime;
                }
            });
        }
    }

    /**
     * Copy one entry of the file list.
     *
     * @param {Object} node
     * @param {string} path destination
     * @param {string} rel
     */
    entry(node, path, rel) {
        if (node.type === 'dir') {
            if (!this.vfs.can(node, 4) || !this.vfs.can(node, 1)) {
                this.ctx.err(`rsync: [sender] opendir "${rel}" failed: Permission denied (13)\n`);
                this.failed = true;
                return;
            }
            this.directory(this.vfs.entries(node), node, path, rel);
        } else if (node.type === 'link') {
            this.link(node, path, rel);
        } else {
            this.file(node, path, rel);
        }
    }
}

/**
 * The error footer of rsync.
 *
 * @param {Object} ctx
 * @param {string} text
 * @param {number} code
 * @param {string} where
 * @returns {number}
 */
const fail = (ctx, text, code, where) => {
    ctx.err(`rsync error: ${text} (code ${code}) at ${where}\n`);
    return code;
};

/**
 * The rsync command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
export const rsync = (ctx) => {
    const {opts, values, operands, bad} = getopt(ctx.args, {
        flags: 'arlptunviqzh', withValue: 'X',
        'long': {'--archive': 'a', '--recursive': 'r', '--links': 'l', '--perms': 'p', '--times': 't', '--update': 'u',
            '--dry-run': 'n', '--verbose': 'v', '--itemize-changes': 'i', '--quiet': 'q', '--delete': 'del',
            '--exclude': 'X'},
    });
    if (bad) {
        ctx.err(`rsync: ${bad}: unknown option\n`);
        return fail(ctx, 'syntax or usage error', 1, 'main.c(1802) [client=3.2.7]');
    }
    if (operands.length < 2 || operands.some((o) => /^[^/]*:/.test(o))) {
        ctx.err(USAGE);
        return 1;
    }
    if (opts.a) {
        Object.assign(opts, {r: true, l: true, p: true, t: true});
    }
    if (opts.q) {
        Object.assign(opts, {v: false, i: false});
    }
    const run = new Transfer(ctx, opts, (values.X || []).map(excludeRule));
    const dest = operands[operands.length - 1];
    const header = () => {
        if (opts.v) {
            ctx.out('sending incremental file list\n');
        }
    };
    // The file list: entries of the destination directory, and the directory whose contents a "src/" operand names.
    const list = [];
    let top = null;
    for (const name of operands.slice(0, -1)) {
        const contents = /(^|\/)\.?$/.test(name);
        const node = run.node(contents ? `${name}/.` : name);
        if (!node) {
            ctx.err(`rsync: [sender] link_stat "${normalizePath(name, run.cwd)}" failed: No such file or directory (2)\n`);
            run.failed = true;
            continue;
        }
        if (node.type === 'dir' && !opts.r) {
            ctx.out(`skipping directory ${contents ? '.' : name.split('/').pop()}\n`);
        } else if (node.type === 'dir' && contents) {
            top = node;
            list.push(...ctx.vfs.entries(node));
        } else {
            list.push([normalizePath(name, run.cwd).split('/').pop(), node]);
        }
    }
    const target = run.node(dest);
    const isDir = target && (target.type === 'dir' || (target.type === 'link' && ctx.vfs.exists(`${dest}/.`, run.cwd)));
    const several = operands.length > 2 || top !== null || (list.length === 1 && list[0][1].type === 'dir');
    if (target && !isDir && several) {
        header();
        ctx.err('ERROR: destination must be a directory when copying more than 1 file\n');
        return fail(ctx, 'errors selecting input/output files, dirs', 3, 'main.c(769) [Receiver=3.2.7]');
    }
    const toDirectory = isDir || several || dest.endsWith('/');
    const full = normalizePath(dest, run.cwd);
    const parent = full.slice(0, full.lastIndexOf('/')) || '/';
    if (list.length && !isDir && !ctx.vfs.exists(parent, '/')) {
        header();
        if (toDirectory) {
            ctx.err(`rsync: [Receiver] mkdir "${full}" failed: No such file or directory (2)\n`);
            return fail(ctx, 'error in file IO', 11, 'main.c(800) [Receiver=3.2.7]');
        }
        ctx.err(`rsync: [Receiver] change_dir#3 "${parent}" failed: No such file or directory (2)\n`);
        return fail(ctx, 'errors selecting input/output files, dirs', 3, 'main.c(847) [Receiver=3.2.7]');
    }
    header();
    if (list.length || top) {
        if (!toDirectory) {
            run.entry(list[0][1], dest, list[0][0]);
        } else if (top) {
            if (!target && (opts.v || opts.i)) {
                ctx.out(`created directory ${dest.replace(/\/+$/, '')}\n`);
            }
            run.directory(list, top, dest, '');
        } else {
            if (!target) {
                if (opts.v || opts.i) {
                    ctx.out(`created directory ${dest.replace(/\/+$/, '')}\n`);
                }
                run.apply(dest, () => ctx.vfs.mkdir(dest, run.cwd, 0o777));
            }
            for (const [name, node] of rsyncOrder(list)) {
                if (!run.excluded(name, node)) {
                    run.entry(node, join(dest, name), name);
                }
            }
        }
    }
    if (opts.v) {
        const bytes = run.sent + run.received;
        const number = (n) => n.toLocaleString('en-US', {maximumFractionDigits: 2, minimumFractionDigits: 2});
        const whole = (n) => n.toLocaleString('en-US');
        ctx.out(`\nsent ${whole(run.sent)} bytes  received ${whole(run.received)} bytes  ${number(bytes * 2)} bytes/sec\n` +
            `total size is ${whole(run.total)}  speedup is ${number(run.total / bytes)}${opts.n ? ' (DRY RUN)' : ''}\n`);
    }
    if (run.failed) {
        return fail(ctx, 'some files/attrs were not transferred (see previous errors)', 23, 'main.c(1356) [sender=3.2.7]');
    }
    return 0;
};
