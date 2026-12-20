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
 * Git engine: real Git objects (blob, tree, commit with SHA-1 ids identical to git), the index, branches, HEAD and
 * the commands init, add, rm --cached, commit, status, log, branch, switch, checkout, merge and rev-parse.
 *
 * Output follows git 2.43 with LC_ALL=C.UTF-8 and output not going to a terminal (no colours).
 *
 * @module     filter_shelllab/engine/git_engine-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {gitObjectId, utf8, concatBytes, hexToBytes} from './sha1-lazy';
import {FsError, compareBytes, normalizePath, hasBits, applyUmask} from './vfs-lazy';
import {countChanges, merge3} from './textdiff-lazy';
import {moreCommands} from './git_more-lazy';
import {remoteCommands, aheadBehind, upstreamStatus} from './git_remote-lazy';
import {rewriteCommands} from './git_rewrite-lazy';
import {Ignore, scanWork, quotePath, ignoreCommands, DEFAULT_EXCLUDE} from './git_ignore-lazy';

export const DEFAULT_AUTHOR = {name: 'Student', email: 'student@shelllab.local'};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A fatal git error: message and exit code. */
class GitError extends Error {
    /**
     * @param {string} text full text printed to stderr
     * @param {number} [code=128]
     */
    constructor(text, code = 128) {
        super(text);
        this.text = text;
        this.code = code;
    }
}

const fatal = (msg, code = 128) => new GitError(`fatal: ${msg}\n`, code);

/**
 * Serialise a tree's entries to the git binary format.
 *
 * @param {Array<{mode: string, name: string, hash: string}>} entries sorted
 * @returns {Uint8Array}
 */
const treeBytes = (entries) => concatBytes(entries.flatMap((e) => [utf8(`${e.mode} ${e.name}\0`), hexToBytes(e.hash)]));

/**
 * Text of a commit object.
 *
 * @param {Object} c {tree, parents, author, committer, message}
 * @returns {string}
 */
export const commitText = (c) => {
    const person = (p) => `${p.name} <${p.email}> ${p.time} ${p.tz || '+0000'}`;
    return `tree ${c.tree}\n` + c.parents.map((p) => `parent ${p}\n`).join('') +
        `author ${person(c.author)}\ncommitter ${person(c.committer)}\n\n${c.message}`;
};

/**
 * Text of an annotated tag object.
 *
 * @param {Object} t {object, objectType, tag, tagger, message}
 * @returns {string}
 */
export const tagText = (t) => `object ${t.object}\ntype ${t.objectType}\ntag ${t.tag}\n` +
    `tagger ${t.tagger.name} <${t.tagger.email}> ${t.tagger.time} ${t.tagger.tz || '+0000'}\n\n${t.message}`;

/**
 * Git sorts tree entries as if directory names ended with a slash.
 *
 * @param {{name: string, mode: string}} a
 * @param {{name: string, mode: string}} b
 * @returns {number}
 */
const treeOrder = (a, b) => compareBytes(a.mode === '40000' ? `${a.name}/` : a.name, b.mode === '40000' ? `${b.name}/` : b.name);

/** One repository. */
export class Repo {
    /**
     * @param {string} root absolute path of the work tree
     */
    constructor(root) {
        this.root = root;
        this.objects = new Map();
        this.refs = new Map();
        this.head = {ref: 'refs/heads/main'};
        this.index = new Map();
        this.merge = null;
        this.config = {};
        this.previous = null;
        this.specialRefs = {};
        this.stash = [];
        this.sequencer = null;
        this.bare = false;
        this.remotes = {};
        this.upstream = {};
        this.reflog = [];
    }

    /**
     * Store an object and return its id.
     *
     * @param {Object} obj {type: blob, content} | {type: tree, entries} | {type: commit, ...}
     * @returns {string}
     */
    put(obj) {
        let body;
        if (obj.type === 'blob') {
            body = utf8(obj.content);
        } else if (obj.type === 'tree') {
            body = treeBytes(obj.entries);
        } else if (obj.type === 'tag') {
            body = utf8(tagText(obj));
        } else {
            body = utf8(commitText(obj));
        }
        const id = gitObjectId(obj.type, body);
        if (!this.objects.has(id)) {
            this.objects.set(id, obj);
        }
        return id;
    }

    /**
     * Id of the commit HEAD points to, or null in a repository without commits.
     *
     * @returns {string|null}
     */
    headCommit() {
        if (this.head.detached) {
            return this.head.detached;
        }
        return this.refs.get(this.head.ref) || null;
    }

    /**
     * Name of the current branch, or null when detached.
     *
     * @returns {string|null}
     */
    branch() {
        return this.head.ref ? this.head.ref.replace(/^refs\/heads\//, '') : null;
    }

    /**
     * Shortest unique abbreviation of an id (at least 7 characters).
     *
     * @param {string} id
     * @returns {string}
     */
    short(id) {
        for (let n = 7; n < 40; n++) {
            const prefix = id.slice(0, n);
            let count = 0;
            for (const k of this.objects.keys()) {
                if (k.startsWith(prefix)) {
                    count++;
                }
            }
            if (count <= 1) {
                return prefix;
            }
        }
        return id;
    }

    /**
     * Flat map of a tree: path => {hash, mode}.
     *
     * @param {string|null} treeId
     * @param {string} [prefix]
     * @returns {Map<string, {hash: string, mode: string}>}
     */
    flatten(treeId, prefix = '') {
        const out = new Map();
        if (!treeId) {
            return out;
        }
        for (const e of this.objects.get(treeId).entries) {
            if (e.mode === '40000') {
                for (const [k, v] of this.flatten(e.hash, `${prefix}${e.name}/`)) {
                    out.set(k, v);
                }
            } else {
                out.set(prefix + e.name, {hash: e.hash, mode: e.mode});
            }
        }
        return out;
    }

    /**
     * Files of a commit (path => {hash, mode}).
     *
     * @param {string|null} commitId
     * @returns {Map}
     */
    filesOf(commitId) {
        return commitId ? this.flatten(this.objects.get(commitId).tree) : new Map();
    }

    /**
     * Write the trees of a flat file map and return the root tree id.
     *
     * @param {Map<string, {hash: string, mode: string}>} files
     * @returns {string}
     */
    writeTree(files) {
        const build = (prefix) => {
            const entries = [];
            const dirs = new Set();
            for (const [path, e] of files) {
                if (!path.startsWith(prefix)) {
                    continue;
                }
                const rest = path.slice(prefix.length);
                const slash = rest.indexOf('/');
                if (slash < 0) {
                    entries.push({mode: e.mode, name: rest, hash: e.hash});
                } else {
                    dirs.add(rest.slice(0, slash));
                }
            }
            for (const d of dirs) {
                entries.push({mode: '40000', name: d, hash: build(`${prefix}${d}/`)});
            }
            entries.sort(treeOrder);
            return this.put({type: 'tree', entries});
        };
        return build('');
    }

    /**
     * Follow annotated tags to the object they point to (a commit in ShellLab).
     *
     * @param {string|null} id
     * @returns {string|null}
     */
    peel(id) {
        let cur = id;
        while (cur && this.objects.get(cur)?.type === 'tag') {
            cur = this.objects.get(cur).object;
        }
        return cur;
    }

    /**
     * The object a revision names without peeling tags (rev-parse v1 gives the tag object), with ^{commit} and ^{}.
     *
     * @param {string} rev
     * @returns {string|null}
     */
    resolveObject(rev) {
        const colon = rev.indexOf(':');
        if (colon >= 0) {
            const left = rev.slice(0, colon);
            const path = rev.slice(colon + 1).replace(/^\//, '');
            if (!left) {
                const e = this.index.get(path);
                return e && !e.conflict ? e.hash : null;
            }
            const cid = this.resolve(left);
            if (!cid) {
                return null;
            }
            const e = this.filesOf(cid).get(path);
            return e ? e.hash : null;
        }
        const peel = /\^\{(commit|)\}$/.exec(rev);
        if (peel) {
            return this.resolve(rev.slice(0, peel.index));
        }
        if (/^[^~^]+$/.test(rev)) {
            if (this.refs.has(`refs/tags/${rev}`) && !this.refs.has(`refs/heads/${rev}`)) {
                return this.refs.get(`refs/tags/${rev}`);
            }
            if (/^[0-9a-f]{4,40}$/.test(rev)) {
                const found = [...this.objects.keys()].filter((k) => k.startsWith(rev) && this.objects.get(k).type !== 'blob' &&
                    this.objects.get(k).type !== 'tree');
                if (found.length === 1) {
                    return found[0];
                }
            }
        }
        return this.resolve(rev);
    }

    /**
     * Resolve a revision (HEAD, branch, tag, remote branch, id prefix, with ~N and ^N) to a commit id.
     *
     * @param {string} rev
     * @returns {string|null}
     */
    resolve(rev) {
        const peel = /\^\{(commit|)\}$/.exec(rev);
        const m = /^(.*?)((?:[~^][0-9]*)*)$/.exec(peel ? rev.slice(0, peel.index) : rev);
        let base = m[1];
        let id = null;
        if (base === 'HEAD' || base === '@') {
            id = this.headCommit();
        } else if (base === 'ORIG_HEAD' || base === 'MERGE_HEAD' || base === 'CHERRY_PICK_HEAD' || base === 'REVERT_HEAD') {
            id = this.specialRefs?.[base] || null;
        } else if (this.refs.has(`refs/heads/${base}`)) {
            id = this.refs.get(`refs/heads/${base}`);
        } else if (this.refs.has(`refs/tags/${base}`)) {
            id = this.peel(this.refs.get(`refs/tags/${base}`));
        } else if (this.refs.has(`refs/remotes/${base}`)) {
            id = this.refs.get(`refs/remotes/${base}`);
        } else if (this.refs.has(`refs/remotes/${base}/HEAD`)) {
            id = this.refs.get(`refs/remotes/${base}/HEAD`);
        } else if (base.startsWith('refs/') && this.refs.has(base)) {
            id = this.peel(this.refs.get(base));
        } else if (/^stash(@\{\d+\})?$/.test(base) && this.stash?.length) {
            const n = base === 'stash' ? 0 : Number(base.slice(7, -1));
            id = this.stash[n] || null;
        } else if (/^[0-9a-f]{4,40}$/.test(base)) {
            const found = [...this.objects.keys()].filter((k) => k.startsWith(base) && this.objects.get(k).type === 'commit');
            id = found.length === 1 ? found[0] : null;
        }
        if (!id) {
            return null;
        }
        for (const [, op, num] of m[2].matchAll(/([~^])([0-9]*)/g)) {
            const n = num === '' ? 1 : Number(num);
            if (op === '~') {
                for (let i = 0; i < n && id; i++) {
                    id = this.objects.get(id).parents[0] || null;
                }
            } else if (n > 0) {
                id = this.objects.get(id).parents[n - 1] || null;
            }
            if (!id) {
                return null;
            }
        }
        base = null;
        return id;
    }

    /**
     * All ancestors of a commit including itself.
     *
     * @param {string} id
     * @returns {Set<string>}
     */
    ancestors(id) {
        const seen = new Set();
        const stack = [id];
        while (stack.length) {
            const c = stack.pop();
            if (!c || seen.has(c)) {
                continue;
            }
            seen.add(c);
            stack.push(...this.objects.get(c).parents);
        }
        return seen;
    }

    /**
     * Best common ancestor of two commits.
     *
     * @param {string} a
     * @param {string} b
     * @returns {string|null}
     */
    mergeBase(a, b) {
        const ofA = this.ancestors(a);
        const common = [...this.ancestors(b)].filter((c) => ofA.has(c));
        const best = common.filter((c) => !common.some((o) => o !== c && this.ancestors(o).has(c)));
        best.sort((x, y) => this.objects.get(y).committer.time - this.objects.get(x).committer.time);
        return best[0] || null;
    }

    /**
     * Commits reachable from the given ids, newest commit date first (git log order).
     *
     * @param {string[]} starts
     * @returns {string[]}
     */
    walk(starts) {
        const queue = [];
        const seen = new Set();
        let counter = 0;
        const add = (id) => {
            if (id && !seen.has(id)) {
                seen.add(id);
                queue.push({id, time: this.objects.get(id).committer.time, n: counter++});
            }
        };
        starts.forEach(add);
        const out = [];
        while (queue.length) {
            queue.sort((x, y) => (y.time - x.time) || (x.n - y.n));
            const {id} = queue.shift();
            out.push(id);
            this.objects.get(id).parents.forEach(add);
        }
        return out;
    }

    /**
     * Plain data for a snapshot (JSON).
     *
     * @returns {Object}
     */
    toJSON() {
        return {
            root: this.root,
            head: this.head,
            refs: Object.fromEntries(this.refs),
            objects: Object.fromEntries(this.objects),
            index: Object.fromEntries(this.index),
            merge: this.merge,
            stash: this.stash.slice(),
            bare: this.bare,
            remotes: Object.assign({}, this.remotes),
            upstream: Object.assign({}, this.upstream),
            config: Object.assign({}, this.config),
            ...(this.hub ? {hub: this.hub} : {}),
        };
    }
}

/**
 * Does the path exist for root? (Another account may be unable to see a repository; that must not forget it.)
 *
 * @param {Object} shell
 * @param {string} path
 * @returns {boolean}
 */
const existsAsRoot = (shell, path) => {
    const saved = [shell.vfs.uid, shell.vfs.gid];
    shell.vfs.uid = 0;
    shell.vfs.gid = 0;
    try {
        return shell.vfs.exists(path, '/', false);
    } finally {
        [shell.vfs.uid, shell.vfs.gid] = saved;
    }
};

/**
 * The repository that contains a directory, or null.
 *
 * @param {Object} shell
 * @param {string} dir absolute path
 * @returns {Repo|null}
 */
export const findRepo = (shell, dir) => {
    let path = dir;
    for (;;) {
        const repo = shell.repos.get(path);
        const marker = repo && (repo.bare ? path : `${path === '/' ? '' : path}/.git`);
        if (repo && shell.vfs.exists(marker, '/', false)) {
            return repo;
        }
        if (repo && !existsAsRoot(shell, marker)) {
            shell.repos.delete(path);
        }
        if (path === '/') {
            return null;
        }
        path = path.slice(0, path.lastIndexOf('/')) || '/';
    }
};

/**
 * Git mode of a file node.
 *
 * @param {Object} node
 * @returns {string}
 */
const modeOf = (node) => {
    if (node.type === 'link') {
        return '120000';
    }
    return hasBits(node.mode, 0o100) ? '100755' : '100644';
};

/**
 * Files of the work tree: path => node (files and links, outside .git).
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @returns {Map<string, Object>}
 */
const workFiles = (shell, repo) => {
    const out = new Map();
    const root = shell.vfs.get(repo.root, '/');
    const visit = (dir, prefix) => {
        for (const [name, node] of shell.vfs.entries(dir)) {
            if (name === '.git' && prefix === '') {
                continue;
            }
            if (node.type === 'dir') {
                visit(node, `${prefix}${name}/`);
            } else {
                out.set(prefix + name, node);
            }
        }
    };
    visit(root, '');
    return out;
};

/**
 * Content of a work tree node as a blob.
 *
 * @param {Object} node
 * @returns {string}
 */
const blobContent = (node) => (node.type === 'link' ? node.target : node.content);

/**
 * Id the blob of a work tree file would have.
 *
 * @param {Object} node
 * @returns {string}
 */
const hashOfNode = (node) => gitObjectId('blob', utf8(blobContent(node)));

/**
 * Write a blob into the work tree.
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @param {string} path relative to the root
 * @param {{hash: string, mode: string}} entry
 */
const checkoutFile = (shell, repo, path, entry) => {
    const vfs = shell.vfs;
    const full = `${repo.root}/${path}`;
    const parts = path.split('/');
    let dir = repo.root;
    for (let i = 0; i < parts.length - 1; i++) {
        dir = `${dir}/${parts[i]}`;
        const r = vfs.lookup(dir, '/', false);
        if (r.node && r.node.type !== 'dir') {
            vfs.unlink(dir, '/');
        }
        if (!r.node || r.node.type !== 'dir') {
            vfs.mkdir(dir, '/');
        }
    }
    const content = repo.objects.get(entry.hash).content;
    const existing = vfs.lookup(full, '/', false).node;
    if (existing && (existing.type === 'link') !== (entry.mode === '120000')) {
        vfs.unlink(full, '/');
    }
    if (entry.mode === '120000') {
        if (vfs.lookup(full, '/', false).node) {
            vfs.unlink(full, '/');
        }
        vfs.symlink(content, full, '/');
        return;
    }
    const node = vfs.writeFile(full, '/', content);
    node.mode = applyUmask(entry.mode === '100755' ? 0o777 : 0o666, vfs.umask);
};

/**
 * Remove a file from the work tree and the directories that became empty.
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @param {string} path
 */
const removeFile = (shell, repo, path) => {
    const vfs = shell.vfs;
    if (!vfs.exists(`${repo.root}/${path}`, '/', false)) {
        return;
    }
    vfs.unlink(`${repo.root}/${path}`, '/');
    let dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    while (dir) {
        const node = vfs.get(`${repo.root}/${dir}`, '/');
        if (node.children.size > 0) {
            break;
        }
        vfs.rmdir(`${repo.root}/${dir}`, '/');
        dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '';
    }
};

/** Status letter by presence: index 1 = only before (D), 2 = only after (A), 3 = both (M). */
const STATUS_LETTER = ['', 'D', 'A', 'M'];

/**
 * Compare HEAD, index and work tree.
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @returns {{staged: Array, unstaged: Array, untracked: string[], ignored: string[], unmerged: Array}}
 */
const compare = (shell, repo) => {
    const headFiles = repo.filesOf(repo.headCommit());
    const work = workFiles(shell, repo);
    const staged = [];
    const unstaged = [];
    const unmerged = [];
    const paths = new Set([...headFiles.keys(), ...repo.index.keys()]);
    for (const path of [...paths].sort(compareBytes)) {
        const h = headFiles.get(path);
        const i = repo.index.get(path);
        if (i && i.conflict) {
            unmerged.push({path, kind: i.conflict.kind});
            continue;
        }
        if (!h && i) {
            staged.push({path, status: 'A'});
        } else if (h && !i) {
            staged.push({path, status: 'D'});
        } else if (h.hash !== i.hash || h.mode !== i.mode) {
            staged.push({path, status: h.mode !== i.mode && h.hash === i.hash ? 'T' : 'M'});
        }
        if (i) {
            const node = work.get(path);
            if (!node) {
                unstaged.push({path, status: 'D'});
            } else if (hashOfNode(node) !== i.hash || modeOf(node) !== i.mode) {
                unstaged.push({path, status: 'M'});
            }
        }
    }
    // Exact renames among the staged changes: a deleted and an added path with the same blob.
    for (const d of staged.filter((c) => c.status === 'D')) {
        const hash = headFiles.get(d.path).hash;
        const add = staged.find((c) => c.status === 'A' && repo.index.get(c.path).hash === hash);
        if (add) {
            add.status = 'R';
            add.from = d.path;
            staged.splice(staged.indexOf(d), 1);
        }
    }
    // Untracked and ignored paths; a directory without tracked files is shown once as "dir/".
    const scan = scanWork(shell, repo, new Ignore(shell, repo));
    return {staged, unstaged, untracked: scan.untracked, ignored: scan.ignored, unmerged};
};

/**
 * Path relative to the current directory, as git status shows it.
 *
 * @param {Repo} repo
 * @param {string} cwd
 * @param {string} path relative to the root
 * @returns {string}
 */
const relPath = (repo, cwd, path) => {
    const abs = `${repo.root === '/' ? '' : repo.root}/${path}`;
    const from = cwd.split('/').filter(Boolean);
    const to = abs.split('/').filter(Boolean);
    const isDir = path.endsWith('/');
    let i = 0;
    while (i < from.length && i < to.length - (isDir ? 0 : 1) && from[i] === to[i]) {
        i++;
    }
    const rel = [...Array(from.length - i).fill('..'), ...to.slice(i)].join('/') || '.';
    return isDir ? `${rel}/` : rel;
};

/**
 * Date as git log prints it.
 *
 * @param {number} t seconds
 * @returns {string}
 */
const logDate = (t) => {
    const d = new Date(t * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${pad(d.getUTCHours())}:` +
        `${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} ${d.getUTCFullYear()} +0000`;
};

/**
 * Clean a commit message like git's "whitespace" cleanup.
 *
 * @param {string} msg
 * @returns {string}
 */
const cleanup = (msg) => {
    const lines = msg.split('\n').map((l) => l.replace(/\s+$/, ''));
    const out = [];
    for (const l of lines) {
        if (l === '' && (out.length === 0 || out[out.length - 1] === '')) {
            continue;
        }
        out.push(l);
    }
    while (out.length && out[out.length - 1] === '') {
        out.pop();
    }
    return out.length ? `${out.join('\n')}\n` : '';
};

/**
 * Changes between two file maps, with exact renames, in path order.
 *
 * @param {Repo} repo
 * @param {Map} before
 * @param {Map} after
 * @returns {Array<Object>} {path, from?, status: A|D|M|R|T, added, deleted, oldMode, newMode}
 */
const changes = (repo, before, after) => {
    const list = [];
    const text = (e) => (e ? repo.objects.get(e.hash).content : '');
    const paths = new Set([...before.keys(), ...after.keys()]);
    for (const path of paths) {
        const a = before.get(path);
        const b = after.get(path);
        if (a && b && a.hash === b.hash && a.mode === b.mode) {
            continue;
        }
        const c = countChanges(text(a), text(b));
        list.push({path, status: STATUS_LETTER[Number(!!a) + 2 * Number(!!b)], added: c.added, deleted: c.deleted,
            oldMode: a && a.mode, newMode: b && b.mode});
    }
    // Exact renames: a deleted and an added file with the same content.
    for (const d of list.filter((x) => x.status === 'D')) {
        const a = list.find((x) => x.status === 'A' && after.get(x.path).hash === before.get(d.path).hash);
        if (a) {
            a.status = 'R';
            a.from = d.path;
            a.added = 0;
            a.deleted = 0;
            list.splice(list.indexOf(d), 1);
        }
    }
    return list.sort((x, y) => compareBytes(x.path, y.path));
};

/**
 * Rename shown with the common part in braces, like git: dir/{a => b}.
 *
 * @param {string} from
 * @param {string} to
 * @returns {string}
 */
const renameText = (from, to) => {
    let pre = 0;
    for (let i = 0; i < Math.min(from.length, to.length); i++) {
        if (from[i] !== to[i]) {
            break;
        }
        if (from[i] === '/') {
            pre = i + 1;
        }
    }
    let suf = 0;
    for (let i = 1; i <= Math.min(from.length, to.length) - pre; i++) {
        if (from[from.length - i] !== to[to.length - i]) {
            break;
        }
        if (from[from.length - i] === '/') {
            suf = i;
        }
    }
    if (pre === 0 && suf === 0) {
        return `${from} => ${to}`;
    }
    return `${from.slice(0, pre)}{${from.slice(pre, from.length - suf)} => ${to.slice(pre, to.length - suf)}}` +
        from.slice(from.length - suf);
};

/**
 * The summary lines after a commit or merge (" 1 file changed, ...", create mode ...).
 *
 * @param {Array} list from changes()
 * @param {boolean} [withModes=true] include create/delete/rename mode lines
 * @returns {string}
 */
const summary = (list, withModes = true) => {
    const ins = list.reduce((s, c) => s + c.added, 0);
    const del = list.reduce((s, c) => s + c.deleted, 0);
    let out = ` ${list.length} file${list.length === 1 ? '' : 's'} changed`;
    if (ins || !del) {
        out += `, ${ins} insertion${ins === 1 ? '' : 's'}(+)`;
    }
    if (del || !ins) {
        out += `, ${del} deletion${del === 1 ? '' : 's'}(-)`;
    }
    out += '\n';
    if (!withModes) {
        return out;
    }
    for (const c of list) {
        if (c.status === 'A') {
            out += ` create mode ${c.newMode} ${c.path}\n`;
        } else if (c.status === 'D') {
            out += ` delete mode ${c.oldMode} ${c.path}\n`;
        } else if (c.status === 'R') {
            out += ` rename ${renameText(c.from, c.path)} (100%)\n`;
        } else if (c.oldMode !== c.newMode) {
            out += ` mode change ${c.oldMode} => ${c.newMode} ${c.path}\n`;
        }
    }
    return out;
};

/**
 * Diffstat lines ( name | 3 ++-) followed by the summary.
 *
 * @param {Array} list
 * @param {boolean} [withModes=true] include create/delete/rename mode lines
 * @returns {string}
 */
const diffstat = (list, withModes = true) => {
    if (!list.length) {
        return '';
    }
    const names = list.map((c) => (c.status === 'R' ? renameText(c.from, c.path) : c.path));
    const nameWidth = Math.max(...names.map((n) => n.length));
    const counts = list.map((c) => String(c.added + c.deleted));
    const countWidth = Math.max(...counts.map((n) => n.length));
    const maxChange = Math.max(...list.map((c) => c.added + c.deleted));
    const graphWidth = Math.max(6, 80 - nameWidth - countWidth - 4 - 1);
    let out = '';
    list.forEach((c, i) => {
        let plus = c.added;
        let minus = c.deleted;
        if (maxChange > graphWidth) {
            plus = Math.round((c.added * graphWidth) / maxChange);
            minus = Math.round((c.deleted * graphWidth) / maxChange);
        }
        const graph = '+'.repeat(plus) + '-'.repeat(minus);
        out += ` ${names[i].padEnd(nameWidth)} | ${counts[i].padStart(countWidth)}${graph ? ` ${graph}` : ''}\n`;
    });
    return out + summary(list, withModes);
};

/**
 * Text of the long git status.
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @param {boolean} forCommit text for the commit message template
 * @param {boolean} [showIgnored=false] git status --ignored
 * @returns {{text: string, clean: boolean}}
 */
const longStatus = (shell, repo, forCommit = false, showIgnored = false) => {
    const st = compare(shell, repo);
    const rel = (p) => relPath(repo, shell.cwd, p);
    let out = repo.head.detached ? `HEAD detached at ${repo.short(repo.head.detached)}\n` : `On branch ${repo.branch()}\n`;
    out += upstreamStatus(repo);
    const initial = !repo.headCommit();
    if (repo.merge) {
        out += st.unmerged.length
            ? 'You have unmerged paths.\n  (fix conflicts and run "git commit")\n  (use "git merge --abort" to abort the merge)\n\n'
            : 'All conflicts fixed but you are still merging.\n  (use "git commit" to conclude merge)\n\n';
    }
    if (initial) {
        out += forCommit ? '\nInitial commit\n\n' : '\nNo commits yet\n\n';
    }
    const label = (s) => ({A: 'new file:', M: 'modified:', D: 'deleted:', T: 'typechange:', R: 'renamed:'}[s]);
    if (st.staged.length) {
        out += 'Changes to be committed:\n';
        if (!repo.merge) {
            out += initial ? '  (use "git rm --cached <file>..." to unstage)\n'
                : '  (use "git restore --staged <file>..." to unstage)\n';
        }
        for (const c of st.staged) {
            out += `\t${label(c.status).padEnd(12)}${c.from !== undefined ? `${rel(c.from)} -> ` : ''}${rel(c.path)}\n`;
        }
        out += '\n';
    }
    if (st.unmerged.length) {
        out += 'Unmerged paths:\n  (use "git add <file>..." to mark resolution)\n';
        for (const c of st.unmerged) {
            const text = {UU: 'both modified:', AA: 'both added:', UD: 'deleted by them:', DU: 'deleted by us:'}[c.kind];
            out += `\t${text.padEnd(17)}${rel(c.path)}\n`;
        }
        out += '\n';
    }
    if (st.unstaged.length) {
        out += 'Changes not staged for commit:\n  (use "git add' + (st.unstaged.some((c) => c.status === 'D') ? '/rm' : '') +
            ' <file>..." to update what will be committed)\n' +
            '  (use "git restore <file>..." to discard changes in working directory)\n';
        for (const c of st.unstaged) {
            out += `\t${label(c.status).padEnd(12)}${rel(c.path)}\n`;
        }
        out += '\n';
    }
    if (st.untracked.length) {
        out += 'Untracked files:\n  (use "git add <file>..." to include in what will be committed)\n';
        for (const p of st.untracked) {
            out += `\t${rel(p)}\n`;
        }
        out += '\n';
    }
    if (showIgnored && st.ignored.length) {
        out += 'Ignored files:\n  (use "git add -f <file>..." to include in what will be committed)\n';
        for (const p of st.ignored) {
            out += `\t${rel(p)}\n`;
        }
        out += '\n';
    }
    const clean = !st.staged.length && !st.unmerged.length;
    if (!st.staged.length) {
        if (st.unstaged.length || st.unmerged.length) {
            out += 'no changes added to commit (use "git add" and/or "git commit -a")\n';
        } else if (st.untracked.length) {
            out += 'nothing added to commit but untracked files present (use "git add" to track)\n';
        } else if (initial) {
            out += 'nothing to commit (create/copy files and use "git add" to track)\n';
        } else {
            out += 'nothing to commit, working tree clean\n';
        }
    }
    return {text: out, clean};
};

/**
 * Pathspec matching: the path is the spec or is under it.
 *
 * @param {string} path relative to the root
 * @param {string} spec relative to the root ('' = everything)
 * @returns {boolean}
 */
const under = (path, spec) => spec === '' || path === spec || path.startsWith(`${spec}/`);

/**
 * Turn a command line path into a path relative to the repository root.
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @param {string} arg
 * @returns {string|null} null when outside the repository
 */
const toRepoPath = (shell, repo, arg) => {
    const abs = normalizePath(arg, shell.cwd);
    if (abs === repo.root) {
        return '';
    }
    const prefix = repo.root === '/' ? '/' : `${repo.root}/`;
    return abs.startsWith(prefix) ? abs.slice(prefix.length) : null;
};

/**
 * The author or committer for a new commit.
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @returns {Object}
 */
const person = (shell, repo) => {
    // After su, an account without its own git settings commits under its own name.
    const other = shell.login && shell.user !== shell.login ? {name: shell.user, email: `${shell.user}@shelllab.local`} : null;
    return {
        name: repo.config['user.name'] || other?.name || shell.gitAuthor?.name || DEFAULT_AUTHOR.name,
        email: repo.config['user.email'] || other?.email || shell.gitAuthor?.email || DEFAULT_AUTHOR.email,
        time: shell.clock,
        tz: '+0000',
    };
};

/**
 * Set the work tree and index to a commit, keeping local changes of files the switch does not touch.
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @param {string|null} target commit id
 * @param {string} verb checkout or merge (for messages)
 */
const moveTo = (shell, repo, target, verb) => {
    const from = repo.filesOf(repo.headCommit());
    const to = repo.filesOf(target);
    const work = workFiles(shell, repo);
    const blocked = [];
    const untrackedBlocked = [];
    for (const path of new Set([...from.keys(), ...to.keys()])) {
        const a = from.get(path);
        const b = to.get(path);
        if (a && b && a.hash === b.hash && a.mode === b.mode) {
            continue;
        }
        const i = repo.index.get(path);
        const node = work.get(path);
        const indexClean = (!a && !i) || (a && i && a.hash === i.hash && a.mode === i.mode);
        const workClean = (!i && !node) || (i && node && hashOfNode(node) === i.hash && modeOf(node) === i.mode);
        if (!a && !i && node) {
            if (!(b && hashOfNode(node) === b.hash)) {
                untrackedBlocked.push(path);
            }
            continue;
        }
        if (!indexClean || !workClean) {
            if (!(b && i && i.hash === b.hash && i.mode === b.mode && workClean)) {
                blocked.push(path);
            }
        }
    }
    if (blocked.length) {
        throw new GitError(`error: Your local changes to the following files would be overwritten by ${verb}:\n` +
            blocked.sort(compareBytes).map((p) => `\t${p}\n`).join('') +
            `Please commit your changes or stash them before you ${verb === 'checkout' ? 'switch branches' : verb}.\n` +
            'Aborting\n', 1);
    }
    if (untrackedBlocked.length) {
        throw new GitError(`error: The following untracked working tree files would be overwritten by ${verb}:\n` +
            untrackedBlocked.sort(compareBytes).map((p) => `\t${p}\n`).join('') +
            `Please move or remove them before you ${verb === 'checkout' ? 'switch branches' : verb}.\nAborting\n`, 1);
    }
    for (const path of new Set([...from.keys(), ...to.keys()])) {
        const a = from.get(path);
        const b = to.get(path);
        if (a && b && a.hash === b.hash && a.mode === b.mode) {
            continue;
        }
        if (b) {
            checkoutFile(shell, repo, path, b);
            repo.index.set(path, {hash: b.hash, mode: b.mode});
        } else {
            removeFile(shell, repo, path);
            repo.index.delete(path);
        }
    }
};

/**
 * Lines like "M\tfile" that git checkout prints for local changes it kept.
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @returns {string}
 */
const keptChanges = (shell, repo) => {
    const st = compare(shell, repo);
    const map = new Map();
    for (const c of st.staged) {
        map.set(c.path, c.status);
    }
    for (const c of st.unstaged) {
        if (!map.has(c.path)) {
            map.set(c.path, c.status);
        }
    }
    return [...map.keys()].sort(compareBytes).map((p) => `${map.get(p)}\t${relPath(repo, shell.cwd, p)}\n`).join('');
};

/**
 * Is the branch name valid for git?
 *
 * @param {string} name
 * @returns {boolean}
 */
const validBranch = (name) => name !== '' && name !== 'HEAD' && !name.startsWith('-') &&
    !/(\.\.|[\s~^:?*[\\]|@\{|\/\/|\.lock$|\/$|^\/|\.$)/.test(name);

/**
 * Refuse a merge-like operation when local changes are in the way of the files it changes.
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @param {Map} baseFiles
 * @param {Map} theirFiles
 * @param {string} [verb=merge]
 */
const checkInTheWay = (shell, repo, baseFiles, theirFiles, verb = 'merge') => {
    const st = compare(shell, repo);
    const dirty = new Set([...st.staged, ...st.unstaged].map((c) => c.path));
    const touched = [...new Set([...theirFiles.keys(), ...baseFiles.keys()])].filter((p) => {
        const b = baseFiles.get(p);
        const t = theirFiles.get(p);
        return (b && b.hash) !== (t && t.hash);
    });
    const inTheWay = touched.filter((p) => dirty.has(p));
    if (inTheWay.length) {
        throw new GitError(`error: Your local changes to the following files would be overwritten by ${verb}:\n` +
            inTheWay.sort(compareBytes).map((p) => `\t${p}\n`).join('') +
            `Please commit your changes or stash them before you ${verb}.\nAborting\n`, 1);
    }
};

/**
 * Three-way merge of file maps.
 *
 * @param {Repo} repo
 * @param {Map} baseFiles
 * @param {Map} ourFiles
 * @param {Map} theirFiles
 * @param {{ours: string, theirs: string}} labels names in conflict markers and messages
 * @returns {{result: Map, conflicts: Array, log: string}}
 */
export const mergeTrees = (repo, baseFiles, ourFiles, theirFiles, labels) => {
    const result = new Map();
    const conflicts = [];
    let log = '';
    const paths = [...new Set([...baseFiles.keys(), ...ourFiles.keys(), ...theirFiles.keys()])].sort(compareBytes);
    for (const path of paths) {
        const b = baseFiles.get(path);
        const o = ourFiles.get(path);
        const t = theirFiles.get(path);
        const same = (x, y) => (!x && !y) || (x && y && x.hash === y.hash && x.mode === y.mode);
        if (same(o, t) || same(b, t)) {
            if (o) {
                result.set(path, o);
            }
            continue;
        }
        if (same(b, o)) {
            if (t) {
                result.set(path, t);
            }
            continue;
        }
        const text = (e) => (e ? repo.objects.get(e.hash).content : '');
        if (o && t) {
            log += `Auto-merging ${path}\n`;
            const merged = merge3(text(b), text(o), text(t), labels);
            const mode = o.mode === (b && b.mode) ? t.mode : o.mode;
            if (merged.conflicts) {
                log += `CONFLICT (${b ? 'content' : 'add/add'}): Merge conflict in ${path}\n`;
                conflicts.push({path, kind: b ? 'UU' : 'AA', content: merged.text, mode, b, o, t});
            } else {
                result.set(path, {hash: repo.put({type: 'blob', content: merged.text}), mode});
            }
        } else {
            // Modified on one side, deleted on the other.
            const kept = o || t;
            const deletedIn = o ? labels.theirs : labels.ours;
            const modifiedIn = o ? labels.ours : labels.theirs;
            log += `CONFLICT (modify/delete): ${path} deleted in ${deletedIn} and modified in ${modifiedIn}.  ` +
                `Version ${modifiedIn} of ${path} left in tree.\n`;
            conflicts.push({path, kind: o ? 'UD' : 'DU', content: text(kept), mode: kept.mode, b, o, t});
        }
    }
    return {result, conflicts, log};
};

/**
 * Write the result of a merge into the work tree and the index (conflicts as unmerged entries).
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @param {Map} ourFiles files of HEAD before the merge
 * @param {Map} result
 * @param {Array} conflicts
 */
const applyMerge = (shell, repo, ourFiles, result, conflicts) => {
    const merged = new Map(result);
    conflicts.forEach((c) => merged.set(c.path, {hash: repo.put({type: 'blob', content: c.content}), mode: c.mode}));
    for (const path of new Set([...ourFiles.keys(), ...merged.keys()])) {
        const now = merged.get(path);
        const before = ourFiles.get(path);
        if (now && (!before || before.hash !== now.hash || before.mode !== now.mode)) {
            checkoutFile(shell, repo, path, now);
        } else if (!now) {
            removeFile(shell, repo, path);
        }
    }
    // Paths changed in the work tree but not by the merge keep their index entry (only possible for files the merge
    // does not touch, see checkInTheWay).
    const index = new Map(result);
    for (const [path, e] of repo.index) {
        const o = ourFiles.get(path);
        const r = result.get(path);
        if (!e.conflict && o && r && o.hash === r.hash && o.mode === r.mode && (e.hash !== o.hash || e.mode !== o.mode)) {
            index.set(path, e);
        } else if (!o && !result.has(path) && !conflicts.some((c) => c.path === path)) {
            index.set(path, e);
        }
    }
    repo.index = index;
    for (const c of conflicts) {
        repo.index.set(c.path, {conflict: {kind: c.kind, base: c.b, ours: c.o, theirs: c.t}});
    }
};

/**
 * The lines git prints after it made a commit: [branch id] subject, an optional Date line, the summary.
 *
 * @param {Repo} repo
 * @param {string} id
 * @param {Object} [o] {showDate}
 * @returns {string}
 */
const commitSummary = (repo, id, o = {}) => {
    const c = repo.objects.get(id);
    const parent = c.parents[0] || null;
    const where = repo.head.detached ? 'detached HEAD' : repo.branch();
    let out = `[${where}${parent ? '' : ' (root-commit)'} ${repo.short(id)}] ${c.message.split('\n')[0]}\n`;
    if (o.showDate) {
        out += ` Date: ${logDate(c.author.time)}\n`;
    }
    return out + summary(changes(repo, repo.filesOf(parent), repo.filesOf(id)));
};

/**
 * Move the current branch (or a detached HEAD) to a commit.
 *
 * @param {Repo} repo
 * @param {string} id
 * @param {string} [message=''] reflog entry message
 */
const setHead = (repo, id, message = '') => {
    if (repo.head.detached) {
        repo.head = {detached: id};
    } else {
        repo.refs.set(repo.head.ref, id);
    }
    if (id && message) {
        repo.reflog.unshift({id, message});
    }
};

/** The git subcommands. */
const SUB = {
    init(ctx, args) {
        const quiet = args.includes('-q') || args.includes('--quiet');
        const bare = args.includes('--bare');
        const dirArg = args.find((a) => !a.startsWith('-'));
        const sh = ctx.shell;
        const root = normalizePath(dirArg || '.', sh.cwd);
        if (dirArg && !sh.vfs.exists(root, '/')) {
            let path = '';
            for (const part of root.split('/').filter(Boolean)) {
                path += `/${part}`;
                if (!sh.vfs.exists(path, '/')) {
                    sh.vfs.mkdir(path, '/');
                }
            }
        }
        const marker = bare ? root : `${root === '/' ? '' : root}/.git`;
        const exists = sh.repos.has(root) && sh.vfs.exists(marker, '/', false);
        if (!exists) {
            const gitDir = `${root === '/' ? '' : root}/.git`;
            if (!bare && !sh.vfs.exists(gitDir, '/', false)) {
                sh.vfs.mkdir(gitDir, '/');
                sh.vfs.mkdir(`${gitDir}/info`, '/');
                sh.vfs.writeFile(`${gitDir}/info/exclude`, '/', DEFAULT_EXCLUDE);
            }
            const repo = new Repo(root);
            repo.bare = bare;
            const b = args.indexOf('-b') >= 0 ? args[args.indexOf('-b') + 1] : (sh.gitDefaultBranch || 'main');
            repo.head = {ref: `refs/heads/${b}`};
            sh.repos.set(root, repo);
        }
        if (!quiet) {
            const where = root === '/' ? '' : root;
            const kind = exists ? 'Reinitialized existing' : 'Initialized empty';
            ctx.out(`${kind} Git repository in ${where}${bare ? '' : '/.git'}/\n`);
        }
        return 0;
    },

    add(ctx, args, repo) {
        const sh = ctx.shell;
        const all = args.includes('-A') || args.includes('--all');
        const force = args.includes('-f') || args.includes('--force');
        const specs = args.filter((a) => !a.startsWith('-'));
        if (!specs.length && !all) {
            ctx.err('Nothing specified, nothing added.\nhint: Maybe you wanted to say \'git add .\'?\n' +
                'hint: Turn this message off by running\nhint: "git config advice.addEmptyPathspec false"\n');
            return 0;
        }
        const work = workFiles(sh, repo);
        const ign = new Ignore(sh, repo);
        const roots = all && !specs.length ? [''] : [];
        const refused = [];
        for (const s of specs) {
            const p = toRepoPath(sh, repo, s);
            if (p === null) {
                throw fatal(`${s}: '${s}' is outside repository at '${repo.root}'`);
            }
            const matches = [...work.keys()].some((w) => under(w, p)) || [...repo.index.keys()].some((w) => under(w, p));
            if (!matches) {
                throw fatal(`pathspec '${s}' did not match any files`);
            }
            const isDir = sh.vfs.lookup(`${repo.root === '/' ? '' : repo.root}/${p}`, '/', false).node?.type === 'dir';
            if (!force && p !== '' && ![...repo.index.keys()].some((k) => under(k, p)) && ign.ignored(p, isDir)) {
                refused.push(s);
                continue;
            }
            roots.push(p);
        }
        for (const p of roots) {
            for (const [path, node] of work) {
                if (under(path, p) && (force || repo.index.has(path) || !ign.ignored(path, false))) {
                    const hash = repo.put({type: 'blob', content: blobContent(node)});
                    repo.index.set(path, {hash, mode: modeOf(node)});
                }
            }
            for (const path of [...repo.index.keys()]) {
                if (under(path, p) && !work.has(path)) {
                    repo.index.delete(path);
                }
            }
        }
        if (refused.length) {
            const advice = Object.keys(repo.config).find((k) => k.toLowerCase() === 'advice.addignoredfile');
            ctx.err('The following paths are ignored by one of your .gitignore files:\n' +
                refused.map((s) => `${s}\n`).join('') + 'hint: Use -f if you really want to add them.\n' +
                (advice && repo.config[advice] === 'false' ? ''
                    : 'hint: Turn this message off by running\nhint: "git config advice.addIgnoredFile false"\n'));
            return 1;
        }
        return 0;
    },

    commit(ctx, rawArgs, repo) {
        const sh = ctx.shell;
        // Clusters of short flags: -qam "text" is -q -a -m "text".
        const args = [];
        for (const a of rawArgs) {
            if (/^-[a-zA-Z]{2,}$/.test(a) && !a.startsWith('-m') && a !== '-am') {
                const at = a.indexOf('m', 1);
                const flags = at < 0 ? a.slice(1) : a.slice(1, at);
                for (const f of flags) {
                    args.push(`-${f}`);
                }
                if (at >= 0) {
                    args.push(at + 1 < a.length ? `-m${a.slice(at + 1)}` : '-m');
                }
            } else {
                args.push(a);
            }
        }
        const messages = [];
        let quiet = false;
        let all = false;
        let allowEmpty = false;
        let noEdit = false;
        let amend = false;
        for (let i = 0; i < args.length; i++) {
            const a = args[i];
            if (a === '-m' || a === '--message') {
                messages.push(args[++i] ?? '');
            } else if (a.startsWith('-m') && a.length > 2 && !a.startsWith('--')) {
                messages.push(a.slice(2));
            } else if (a.startsWith('--message=')) {
                messages.push(a.slice(10));
            } else if (a === '-q' || a === '--quiet') {
                quiet = true;
            } else if (a === '-a' || a === '--all') {
                all = true;
            } else if (a === '-am') {
                all = true;
                messages.push(args[++i] ?? '');
            } else if (a === '--allow-empty') {
                allowEmpty = true;
            } else if (a === '--no-edit') {
                noEdit = true;
            } else if (a === '--amend') {
                amend = true;
            }
        }
        if (amend && !repo.headCommit()) {
            throw fatal('You have nothing to amend.');
        }
        if (amend && repo.merge) {
            throw fatal('You are in the middle of a merge -- cannot amend.');
        }
        if ([...repo.index.values()].some((e) => e.conflict)) {
            ctx.out([...repo.index.keys()].filter((k) => repo.index.get(k).conflict).sort(compareBytes)
                .map((k) => `U\t${relPath(repo, sh.cwd, k)}\n`).join(''));
            throw new GitError('error: Committing is not possible because you have unmerged files.\n' +
                "hint: Fix them up in the work tree, and then use 'git add/rm <file>'\n" +
                'hint: as appropriate to mark resolution and make a commit.\n' +
                'fatal: Exiting because of an unresolved conflict.\n');
        }
        if (all) {
            const work = workFiles(sh, repo);
            for (const [path] of repo.index) {
                const node = work.get(path);
                if (node) {
                    repo.index.set(path, {hash: repo.put({type: 'blob', content: blobContent(node)}), mode: modeOf(node)});
                } else {
                    repo.index.delete(path);
                }
            }
        }
        const old = amend ? repo.objects.get(repo.headCommit()) : null;
        const seq = repo.sequencer;
        let message;
        if (messages.length) {
            message = cleanup(messages.join('\n\n'));
        } else if (repo.merge) {
            // The editor of the merge message is not available: the prepared message is used as with --no-edit.
            message = cleanup(repo.merge.message);
        } else if (seq && seq.message) {
            message = cleanup(seq.message);
        } else if (amend) {
            message = old.message;
        } else {
            void noEdit;
            ctx.err(`shelllab: ${sh.t('msg_git_editor')}\n`);
            return 1;
        }
        const parent = amend ? (old.parents[0] || null) : repo.headCommit();
        const tree = repo.writeTree(repo.index);
        const parentTree = parent ? repo.objects.get(parent).tree : null;
        if (!amend && (tree === parentTree && !repo.merge && !allowEmpty || (!parent && repo.index.size === 0 && !allowEmpty))) {
            ctx.out(longStatus(sh, repo, true).text);
            return 1;
        }
        if (message === '') {
            ctx.err('Aborting commit due to empty commit message.\n');
            return 1;
        }
        let parents = [];
        if (amend) {
            parents = old.parents.slice();
        } else if (parent) {
            parents = [parent];
        }
        if (repo.merge) {
            parents.push(repo.merge.head);
        }
        const who = person(sh, repo);
        let author = who;
        if (amend) {
            author = old.author;
        } else if (seq && seq.author) {
            author = seq.author;
        }
        const id = repo.put({type: 'commit', tree, parents, author, committer: who, message});
        repo.specialRefs.ORIG_HEAD = amend ? repo.headCommit() : repo.specialRefs.ORIG_HEAD;
        let kind = 'commit (initial)';
        if (amend) {
            kind = 'commit (amend)';
        } else if (parent) {
            kind = 'commit';
        }
        setHead(repo, id, `${kind}: ${message.split('\n')[0]}`);
        repo.merge = null;
        if (seq && !seq.rebase) {
            repo.sequencer = null;
        }
        if (!quiet) {
            ctx.out(commitSummary(repo, id, {showDate: amend || !!(seq && (seq.author || seq.op === 'revert'))}));
        }
        return 0;
    },

    status(ctx, args, repo) {
        const sh = ctx.shell;
        const porcelain = args.includes('--porcelain');
        const short = porcelain || args.includes('-s') || args.includes('--short');
        const showIgnored = args.includes('--ignored') || args.includes('--ignored=traditional');
        if (!short) {
            ctx.out(longStatus(sh, repo, false, showIgnored).text);
            return 0;
        }
        const st = compare(sh, repo);
        const rel = (p) => quotePath(porcelain ? p : relPath(repo, sh.cwd, p));
        const rows = new Map();
        for (const c of st.staged) {
            rows.set(c.path, [c.status, ' ']);
        }
        for (const c of st.unstaged) {
            const r = rows.get(c.path) || [' ', ' '];
            r[1] = c.status;
            rows.set(c.path, r);
        }
        for (const c of st.unmerged) {
            rows.set(c.path, [c.kind[0], c.kind[1]]);
        }
        let out = '';
        const from = new Map(st.staged.filter((c) => c.from !== undefined).map((c) => [c.path, c.from]));
        for (const p of [...rows.keys()].sort(compareBytes)) {
            out += `${rows.get(p).join('')} ${from.has(p) ? `${rel(from.get(p))} -> ` : ''}${rel(p)}\n`;
        }
        for (const p of st.untracked) {
            out += `?? ${rel(p)}\n`;
        }
        if (showIgnored) {
            for (const p of st.ignored) {
                out += `!! ${rel(p)}\n`;
            }
        }
        ctx.out(out);
        return 0;
    },

    branch(ctx, args, repo) {
        const del = args.find((a) => a === '-d' || a === '-D' || a === '--delete');
        const names = args.filter((a) => !a.startsWith('-'));
        const heads = [...repo.refs.keys()].filter((r) => r.startsWith('refs/heads/')).map((r) => r.slice(11)).sort(compareBytes);
        if (del) {
            let code = 0;
            if (!names.length) {
                throw fatal('branch name required');
            }
            for (const name of names) {
                const ref = `refs/heads/${name}`;
                if (!repo.refs.has(ref)) {
                    ctx.err(`error: branch '${name}' not found\n`);
                    code = 1;
                    continue;
                }
                if (repo.head.ref === ref) {
                    ctx.err(`error: cannot delete branch '${name}' used by worktree at '${repo.root}'\n`);
                    code = 1;
                    continue;
                }
                const id = repo.refs.get(ref);
                const head = repo.headCommit();
                if (del !== '-D' && !(head && repo.ancestors(head).has(id))) {
                    ctx.err(`error: the branch '${name}' is not fully merged.\n` +
                        `If you are sure you want to delete it, run 'git branch -D ${name}'\n`);
                    code = 1;
                    continue;
                }
                repo.refs.delete(ref);
                ctx.out(`Deleted branch ${name} (was ${repo.short(id)}).\n`);
            }
            return code;
        }
        if (!names.length) {
            const showAll = args.includes('-a') || args.includes('--all');
            const showRemotes = args.includes('-r') || args.includes('--remotes');
            const vv = args.includes('-vv');
            const verbose = vv || args.includes('-v') || args.includes('--verbose');
            const remotes = [...repo.refs.keys()].filter((r) => r.startsWith('refs/remotes/')).map((r) => r.slice(13))
                .sort(compareBytes);
            const rows = [];
            if (!showRemotes) {
                if (repo.head.detached) {
                    rows.push({cur: true, label: `(HEAD detached at ${repo.short(repo.head.detached)})`,
                        id: repo.head.detached, local: null});
                }
                for (const h of heads) {
                    rows.push({cur: repo.branch() === h, label: h, id: repo.refs.get(`refs/heads/${h}`), local: h});
                }
            }
            if (showAll || showRemotes) {
                for (const r of remotes) {
                    rows.push({cur: false, label: showAll ? `remotes/${r}` : r, id: repo.refs.get(`refs/remotes/${r}`),
                        local: null});
                }
            }
            const width = verbose && rows.length ? Math.max(...rows.map((r) => r.label.length)) : 0;
            let out = '';
            for (const row of rows) {
                const pre = row.cur ? '* ' : '  ';
                if (!verbose) {
                    out += `${pre}${row.label}\n`;
                    continue;
                }
                let track = '';
                if (vv && row.local && repo.upstream[row.local]) {
                    const up = repo.upstream[row.local];
                    const name = `${up.remote}/${up.branch}`;
                    const remId = repo.refs.get(`refs/remotes/${name}`);
                    const {ahead, behind} = aheadBehind(repo, row.id, remId);
                    const parts = [];
                    if (ahead) {
                        parts.push(`ahead ${ahead}`);
                    }
                    if (behind) {
                        parts.push(`behind ${behind}`);
                    }
                    track = `[${name}${parts.length ? `: ${parts.join(', ')}` : ''}] `;
                }
                const subj = repo.objects.get(row.id).message.split('\n')[0];
                out += `${pre}${row.label.padEnd(width)} ${repo.short(row.id)} ${track}${subj}\n`;
            }
            ctx.out(out);
            return 0;
        }
        const name = names[0];
        if (!validBranch(name)) {
            throw fatal(`'${name}' is not a valid branch name`);
        }
        if (repo.refs.has(`refs/heads/${name}`)) {
            throw fatal(`a branch named '${name}' already exists`);
        }
        const start = names[1] || 'HEAD';
        const id = repo.resolve(start);
        if (!id) {
            throw fatal(`not a valid object name: '${start === 'HEAD' ? repo.branch() : start}'`);
        }
        repo.refs.set(`refs/heads/${name}`, id);
        return 0;
    },

    switch(ctx, args, repo) {
        const create = args.find((a) => a === '-c' || a === '-C' || a === '--create');
        const detach = args.includes('--detach') || args.includes('-d');
        const quiet = args.includes('-q') || args.includes('--quiet');
        const names = args.filter((a) => !a.startsWith('-'));
        return switchTo(ctx, repo, names, {create: !!create, detach, quiet, command: 'switch'});
    },

    checkout(ctx, args, repo) {
        const dash = args.indexOf('--');
        if (dash >= 0) {
            return restorePaths(ctx, repo, args.slice(dash + 1));
        }
        const create = args.includes('-b') || args.includes('-B');
        const quiet = args.includes('-q') || args.includes('--quiet');
        const names = args.filter((a) => !a.startsWith('-'));
        if (!create && names.length === 1 && !repo.resolve(names[0]) && repo.index.has(toRepoPath(ctx.shell, repo, names[0]))) {
            return restorePaths(ctx, repo, names);
        }
        return switchTo(ctx, repo, names, {create, detach: false, quiet, command: 'checkout'});
    },

    merge(ctx, args, repo) {
        const sh = ctx.shell;
        if (args.includes('--abort')) {
            if (!repo.merge) {
                throw fatal('There is no merge to abort (MERGE_HEAD missing).');
            }
            const head = repo.headCommit();
            const files = repo.filesOf(head);
            for (const [path, e] of repo.index) {
                if (!files.has(path) && e.conflict) {
                    removeFile(sh, repo, path);
                }
            }
            repo.index = new Map();
            for (const [path, e] of files) {
                checkoutFile(sh, repo, path, e);
                repo.index.set(path, e);
            }
            repo.merge = null;
            return 0;
        }
        let noFf = false;
        let ffOnly = false;
        let quiet = false;
        let message = null;
        const revs = [];
        for (let i = 0; i < args.length; i++) {
            const a = args[i];
            if (a === '--no-ff') {
                noFf = true;
            } else if (a === '--ff-only') {
                ffOnly = true;
            } else if (a === '-q' || a === '--quiet') {
                quiet = true;
            } else if (a === '-m') {
                message = args[++i];
            } else if (!a.startsWith('-')) {
                revs.push(a);
            }
        }
        if (repo.merge) {
            throw new GitError('error: Merging is not possible because you have unmerged files.\n' +
                "hint: Fix them up in the work tree, and then use 'git add/rm <file>'\n" +
                'hint: as appropriate to mark resolution and make a commit.\n' +
                'fatal: Exiting because of an unresolved conflict.\n');
        }
        if (!revs.length) {
            throw fatal('No remote for the current branch.');
        }
        const name = revs[0];
        const theirs = repo.resolve(name);
        if (!theirs) {
            throw new GitError(`merge: ${name} - not something we can merge\n`, 1);
        }
        const ours = repo.headCommit();
        const out = (t) => {
            if (!quiet) {
                ctx.out(t);
            }
        };
        if (ours && repo.ancestors(ours).has(theirs)) {
            out('Already up to date.\n');
            return 0;
        }
        const base = ours ? repo.mergeBase(ours, theirs) : null;
        if (!ours || (base === ours && !noFf)) {
            moveTo(sh, repo, theirs, 'merge');
            out(`Updating ${ours ? repo.short(ours) : ''}..${repo.short(theirs)}\nFast-forward\n`);
            out(diffstat(changes(repo, repo.filesOf(ours), repo.filesOf(theirs))));
            setHead(repo, theirs, `merge ${name}: Fast-forward`);
            return 0;
        }
        if (ffOnly) {
            throw new GitError("hint: Diverging branches can't be fast-forwarded, you need to either:\nhint: \n" +
                'hint: \tgit merge --no-ff\nhint: \nhint: or:\nhint: \nhint: \tgit rebase\nhint: \n' +
                'hint: Disable this message with "git config advice.diverging false"\n' +
                'fatal: Not possible to fast-forward, aborting.\n');
        }
        const into = repo.branch();
        const defaultMsg = `Merge branch '${name}'${into && into !== 'main' && into !== 'master' ? ` into ${into}` : ''}\n`;
        const baseFiles = repo.filesOf(base);
        const ourFiles = repo.filesOf(ours);
        const theirFiles = repo.filesOf(theirs);
        checkInTheWay(sh, repo, baseFiles, theirFiles);
        const {result, conflicts, log} = mergeTrees(repo, baseFiles, ourFiles, theirFiles, {ours: 'HEAD', theirs: name});
        applyMerge(sh, repo, ourFiles, result, conflicts);
        if (conflicts.length) {
            repo.merge = {head: theirs, message: message ?? defaultMsg};
            ctx.out(log + 'Automatic merge failed; fix conflicts and then commit the result.\n');
            return 1;
        }
        const tree = repo.writeTree(repo.index);
        const who = person(sh, repo);
        const id = repo.put({type: 'commit', tree, parents: [ours, theirs], author: who, committer: who,
            message: cleanup(message ?? defaultMsg)});
        setHead(repo, id, `merge ${name}: Merge made by the 'ort' strategy.`);
        out(log + "Merge made by the 'ort' strategy.\n");
        out(diffstat(changes(repo, ourFiles, repo.filesOf(id))));
        return 0;
    },

    'rev-parse'(ctx, args, repo) {
        let short = false;
        let abbrevRef = false;
        let out = '';
        for (const a of args) {
            if (a === '--short') {
                short = true;
            } else if (a === '--abbrev-ref') {
                abbrevRef = true;
            } else if (a === '--show-toplevel') {
                out += `${repo.root}\n`;
            } else if (a === '--is-inside-work-tree') {
                out += 'true\n';
            } else {
                if (abbrevRef && a === 'HEAD') {
                    out += `${repo.head.detached ? 'HEAD' : repo.branch()}\n`;
                    continue;
                }
                const id = repo.resolveObject(a);
                if (!id) {
                    ctx.out(out);
                    ctx.out(`${a}\n`);
                    throw fatal(`ambiguous argument '${a}': unknown revision or path not in the working tree.\n` +
                        "Use '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'");
                }
                out += `${short ? repo.short(id) : id}\n`;
            }
        }
        ctx.out(out);
        return 0;
    },

    config(ctx, args, repo) {
        const rest = args.filter((a) => a !== '--global' && a !== '--local');
        if (rest.length === 1) {
            const v = repo.config[rest[0]] ?? (rest[0] === 'user.name' ? ctx.shell.gitAuthor?.name : undefined);
            if (v === undefined) {
                return 1;
            }
            ctx.out(`${v}\n`);
            return 0;
        }
        if (rest.length >= 2) {
            repo.config[rest[0]] = rest.slice(1).join(' ');
        }
        return 0;
    },
};

const objectBody = (obj) => {
    if (obj.type === 'blob') {
        return obj.content;
    }
    if (obj.type === 'tag') {
        return tagText(obj);
    }
    if (obj.type === 'commit') {
        return commitText(obj);
    }
    return '';
};

Object.assign(SUB, moreCommands({
    GitError, fatal, compare, workFiles, blobContent, hashOfNode, modeOf, checkoutFile, removeFile, relPath, cleanup,
    diffstat, under, toRepoPath, person, mergeTrees, applyMerge, checkInTheWay, commitSummary, setHead, SUB,
    objectBody, writeIndexTree: (repo) => repo.writeTree(repo.index), longStatus,
}));

Object.assign(SUB, remoteCommands({
    Repo, GitError, fatal, checkoutFile, setHead, SUB,
}));

Object.assign(SUB, ignoreCommands({fatal, toRepoPath, relPath, under, compare}));

Object.assign(SUB, rewriteCommands({
    GitError, fatal, compare, workFiles, blobContent, hashOfNode, modeOf, checkoutFile, removeFile, person,
    mergeTrees, applyMerge, moveTo, commitSummary, setHead, diffstat, changes, longStatus,
}));

/**
 * Restore paths for git checkout --: files from the index.
 *
 * @param {Object} ctx
 * @param {Repo} repo
 * @param {string[]} specs
 * @returns {number}
 */
const restorePaths = (ctx, repo, specs) => {
    const sh = ctx.shell;
    for (const s of specs) {
        const p = toRepoPath(sh, repo, s);
        const paths = [...repo.index.keys()].filter((k) => under(k, p ?? '\0'));
        if (!paths.length) {
            ctx.err(`error: pathspec '${s}' did not match any file(s) known to git\n`);
            return 1;
        }
        for (const k of paths) {
            const e = repo.index.get(k);
            if (!e.conflict) {
                checkoutFile(sh, repo, k, e);
            }
        }
    }
    return 0;
};

/**
 * Switch to a branch (or create one, or detach).
 *
 * @param {Object} ctx
 * @param {Repo} repo
 * @param {string[]} names
 * @param {Object} o create, detach, command
 * @returns {number}
 */
const switchTo = (ctx, repo, names, o) => {
    const sh = ctx.shell;
    let name = names[0];
    if (name === '-') {
        name = repo.previous;
        if (!name) {
            throw fatal(o.command === 'switch' ? 'invalid reference: @{-1}' : 'invalid reference: @{-1}');
        }
    }
    if (!name) {
        if (o.command === 'checkout') {
            return 0;
        }
        throw fatal('missing branch or commit argument');
    }
    const before = repo.head.detached ? repo.short(repo.head.detached) : repo.branch();
    if (o.create) {
        if (!validBranch(name)) {
            throw fatal(`'${name}' is not a valid branch name`);
        }
        if (repo.refs.has(`refs/heads/${name}`)) {
            throw fatal(`a branch named '${name}' already exists`);
        }
        const start = names[1] ? repo.resolve(names[1]) : repo.headCommit();
        if (names[1] && !start) {
            throw fatal(`invalid reference: ${names[1]}`);
        }
        if (start) {
            moveTo(sh, repo, start, 'checkout');
            repo.refs.set(`refs/heads/${name}`, start);
        }
        repo.head = {ref: `refs/heads/${name}`};
        repo.previous = before;
        if (names[1]) {
            ctx.out(keptChanges(sh, repo));
        }
        if (!o.quiet) {
            ctx.err(`Switched to a new branch '${name}'\n`);
        }
        return 0;
    }
    const ref = `refs/heads/${name}`;
    if (repo.refs.has(ref) && !o.detach) {
        if (repo.head.ref === ref) {
            ctx.out(keptChanges(sh, repo));
            if (!o.quiet) {
                ctx.err(`Already on '${name}'\n`);
            }
            return 0;
        }
        moveTo(sh, repo, repo.refs.get(ref), 'checkout');
        repo.head = {ref};
        repo.previous = before;
        ctx.out(keptChanges(sh, repo));
        if (!o.quiet) {
            ctx.err(`Switched to branch '${name}'\n`);
        }
        return 0;
    }
    const id = repo.resolve(name);
    if (!id) {
        if (o.command === 'checkout') {
            ctx.err(`error: pathspec '${name}' did not match any file(s) known to git\n`);
            return 1;
        }
        throw fatal(`invalid reference: ${name}`);
    }
    if (o.command === 'switch' && !o.detach) {
        throw new GitError(`fatal: a branch is expected, got commit '${name}'\n` +
            'hint: If you want to detach HEAD at the commit, try again with the --detach option.\n');
    }
    moveTo(sh, repo, id, 'checkout');
    repo.head = {detached: id};
    repo.previous = before;
    ctx.out(keptChanges(sh, repo));
    if (!o.quiet) {
        ctx.err(`HEAD is now at ${repo.short(id)} ${repo.objects.get(id).message.split('\n')[0]}\n`);
    }
    return 0;
};

/**
 * The git command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
export const gitCommand = (ctx) => {
    const args = ctx.args.slice();
    // Global options before the subcommand: -C <dir>, -c name=value.
    let cwd = ctx.shell.cwd;
    const overrides = {};
    while (args.length && args[0].startsWith('-')) {
        const a = args.shift();
        if (a === '-C') {
            cwd = normalizePath(args.shift() || '.', cwd);
        } else if (a === '-c') {
            const [k, v] = (args.shift() || '').split('=');
            overrides[k] = v ?? 'true';
        } else if (a === '--version') {
            ctx.out('git version 2.43.0 (ShellLab)\n');
            return 0;
        }
    }
    const sub = args.shift();
    if (!sub) {
        ctx.out('usage: git [-v | --version] [-h | --help] [-C <path>] [-c <name>=<value>]\n           <command> [<args>]\n');
        return 1;
    }
    // Clusters of short flags (-qu, -qc) are separate flags, except where the first letter takes an attached value.
    if (['push', 'pull', 'fetch', 'switch', 'checkout', 'merge'].includes(sub)) {
        const spread = [];
        for (const a of args) {
            if (/^-[a-zA-Z]{2,}$/.test(a) && !/^-[bBmCt]/.test(a)) {
                spread.push(...[...a.slice(1)].map((f) => `-${f}`));
            } else {
                spread.push(a);
            }
        }
        args.splice(0, args.length, ...spread);
    }
    const impl = SUB[sub];
    if (!impl) {
        ctx.err(`git: '${sub}' is not a git command. See 'git --help'.\n`);
        return 1;
    }
    const shell = ctx.shell;
    const savedCwd = shell.cwd;
    shell.cwd = cwd;
    if (overrides['init.defaultBranch']) {
        shell.gitDefaultBranch = overrides['init.defaultBranch'];
    }
    try {
        let repo = null;
        if (sub !== 'init' && sub !== 'clone') {
            repo = findRepo(shell, cwd);
            if (!repo) {
                throw fatal('not a git repository (or any of the parent directories): .git');
            }
        }
        return impl(ctx, args, repo);
    } catch (e) {
        if (e instanceof GitError) {
            ctx.err(e.text);
            return e.code;
        }
        if (e instanceof FsError) {
            ctx.err(`error: ${e.path}: ${e.message}\n`);
            return 1;
        }
        throw e;
    } finally {
        shell.cwd = savedCwd;
    }
};
