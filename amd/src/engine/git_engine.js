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
 * @module     filter_shelllab/engine/git_engine
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {gitObjectId, utf8, concatBytes, hexToBytes} from './sha1';
import {FsError, compareBytes, normalizePath, hasBits, applyUmask} from './vfs';
import {countChanges, merge3} from './textdiff';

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
     * Resolve a revision (HEAD, branch, id prefix, with ~N and ^N) to a commit id.
     *
     * @param {string} rev
     * @returns {string|null}
     */
    resolve(rev) {
        const m = /^(.*?)((?:[~^][0-9]*)*)$/.exec(rev);
        let base = m[1];
        let id = null;
        if (base === 'HEAD' || base === '@') {
            id = this.headCommit();
        } else if (this.refs.has(`refs/heads/${base}`)) {
            id = this.refs.get(`refs/heads/${base}`);
        } else if (this.refs.has(`refs/tags/${base}`)) {
            id = this.refs.get(`refs/tags/${base}`);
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
        };
    }
}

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
        if (repo && shell.vfs.exists(`${path === '/' ? '' : path}/.git`, '/', false)) {
            return repo;
        }
        if (repo) {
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
 * @returns {{staged: Array, unstaged: Array, untracked: string[], unmerged: Array}}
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
    // Untracked files; a directory with only untracked files is shown once as "dir/".
    const untrackedFiles = [...work.keys()].filter((p) => !repo.index.has(p)).sort(compareBytes);
    const tracked = [...repo.index.keys()];
    const untracked = new Set();
    for (const p of untrackedFiles) {
        const parts = p.split('/');
        let shown = p;
        for (let n = 1; n < parts.length; n++) {
            const dir = `${parts.slice(0, n).join('/')}/`;
            if (!tracked.some((t) => t.startsWith(dir))) {
                shown = dir;
                break;
            }
        }
        untracked.add(shown);
    }
    return {staged, unstaged, untracked: [...untracked].sort(compareBytes), unmerged};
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
 * @returns {string}
 */
const summary = (list) => {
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
 * @returns {string}
 */
const diffstat = (list) => {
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
    return out + summary(list);
};

/**
 * Text of the long git status.
 *
 * @param {Object} shell
 * @param {Repo} repo
 * @param {boolean} forCommit text for the commit message template
 * @returns {{text: string, clean: boolean}}
 */
const longStatus = (shell, repo, forCommit = false) => {
    const st = compare(shell, repo);
    const rel = (p) => relPath(repo, shell.cwd, p);
    let out = repo.head.detached ? `HEAD detached at ${repo.short(repo.head.detached)}\n` : `On branch ${repo.branch()}\n`;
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
            out += `\t${label(c.status).padEnd(12)}${rel(c.path)}\n`;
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
const person = (shell, repo) => ({
    name: repo.config['user.name'] || shell.gitAuthor?.name || DEFAULT_AUTHOR.name,
    email: repo.config['user.email'] || shell.gitAuthor?.email || DEFAULT_AUTHOR.email,
    time: shell.clock,
    tz: '+0000',
});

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

/** The git subcommands. */
const SUB = {
    init(ctx, args) {
        const quiet = args.includes('-q') || args.includes('--quiet');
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
        const exists = sh.repos.has(root) && sh.vfs.exists(`${root === '/' ? '' : root}/.git`, '/', false);
        if (!exists) {
            if (!sh.vfs.exists(`${root}/.git`, '/', false)) {
                sh.vfs.mkdir(`${root}/.git`, '/');
            }
            const repo = new Repo(root);
            const b = args.indexOf('-b') >= 0 ? args[args.indexOf('-b') + 1] : (sh.gitDefaultBranch || 'main');
            repo.head = {ref: `refs/heads/${b}`};
            sh.repos.set(root, repo);
        }
        if (!quiet) {
            const where = root === '/' ? '' : root;
            ctx.out(`${exists ? 'Reinitialized existing' : 'Initialized empty'} Git repository in ${where}/.git/\n`);
        }
        return 0;
    },

    add(ctx, args, repo) {
        const sh = ctx.shell;
        const all = args.includes('-A') || args.includes('--all');
        const specs = args.filter((a) => !a.startsWith('-'));
        if (!specs.length && !all) {
            ctx.err('Nothing specified, nothing added.\nhint: Maybe you wanted to say \'git add .\'?\n' +
                'hint: Turn this message off by running\nhint: "git config advice.addEmptyPathspec false"\n');
            return 0;
        }
        const work = workFiles(sh, repo);
        const roots = all && !specs.length ? [''] : [];
        for (const s of specs) {
            const p = toRepoPath(sh, repo, s);
            if (p === null) {
                throw fatal(`${s}: '${s}' is outside repository at '${repo.root}'`);
            }
            const matches = [...work.keys()].some((w) => under(w, p)) || [...repo.index.keys()].some((w) => under(w, p));
            if (!matches) {
                throw fatal(`pathspec '${s}' did not match any files`);
            }
            roots.push(p);
        }
        for (const p of roots) {
            for (const [path, node] of work) {
                if (under(path, p)) {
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
        return 0;
    },

    rm(ctx, args, repo) {
        const sh = ctx.shell;
        const cached = args.includes('--cached');
        const recursive = args.includes('-r');
        const quiet = args.includes('-q');
        const specs = args.filter((a) => !a.startsWith('-'));
        for (const s of specs) {
            const p = toRepoPath(sh, repo, s);
            const paths = [...repo.index.keys()].filter((k) => under(k, p ?? '\0'));
            if (!paths.length) {
                throw fatal(`pathspec '${s}' did not match any files`);
            }
            if (paths.some((k) => k !== p) && !recursive) {
                throw fatal(`not removing '${s}' recursively without -r`);
            }
            for (const k of paths.sort(compareBytes)) {
                repo.index.delete(k);
                if (!cached) {
                    removeFile(sh, repo, k);
                }
                if (!quiet) {
                    ctx.out(`rm '${k}'\n`);
                }
            }
        }
        return 0;
    },

    commit(ctx, args, repo) {
        const sh = ctx.shell;
        const messages = [];
        let quiet = false;
        let all = false;
        let allowEmpty = false;
        let noEdit = false;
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
            }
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
        let message;
        if (messages.length) {
            message = cleanup(messages.join('\n\n'));
        } else if (repo.merge && noEdit) {
            message = cleanup(repo.merge.message);
        } else {
            ctx.err(`shelllab: ${sh.t('msg_git_editor')}\n`);
            return 1;
        }
        const parent = repo.headCommit();
        const tree = repo.writeTree(repo.index);
        const parentTree = parent ? repo.objects.get(parent).tree : null;
        if (tree === parentTree && !repo.merge && !allowEmpty || (!parent && repo.index.size === 0 && !allowEmpty)) {
            ctx.out(longStatus(sh, repo, true).text);
            return 1;
        }
        if (message === '') {
            ctx.err('Aborting commit due to empty commit message.\n');
            return 1;
        }
        const parents = parent ? [parent] : [];
        if (repo.merge) {
            parents.push(repo.merge.head);
        }
        const who = person(sh, repo);
        const id = repo.put({type: 'commit', tree, parents, author: who, committer: who, message});
        if (repo.head.detached) {
            repo.head = {detached: id};
        } else {
            repo.refs.set(repo.head.ref, id);
        }
        repo.merge = null;
        if (!quiet) {
            const where = repo.head.detached ? 'detached HEAD' : repo.branch();
            ctx.out(`[${where}${parent ? '' : ' (root-commit)'} ${repo.short(id)}] ${message.split('\n')[0]}\n`);
            ctx.out(summary(changes(repo, repo.filesOf(parent), repo.flatten(tree))));
        }
        return 0;
    },

    status(ctx, args, repo) {
        const sh = ctx.shell;
        const porcelain = args.includes('--porcelain');
        const short = porcelain || args.includes('-s') || args.includes('--short');
        if (!short) {
            ctx.out(longStatus(sh, repo).text);
            return 0;
        }
        const st = compare(sh, repo);
        const rel = (p) => (porcelain ? p : relPath(repo, sh.cwd, p));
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
        for (const p of [...rows.keys()].sort(compareBytes)) {
            out += `${rows.get(p).join('')} ${rel(p)}\n`;
        }
        for (const p of st.untracked) {
            out += `?? ${rel(p)}\n`;
        }
        ctx.out(out);
        return 0;
    },

    log(ctx, args, repo) {
        const sh = ctx.shell;
        let oneline = false;
        let max = Infinity;
        let decorate = sh.tty;
        const revs = [];
        let all = false;
        for (let i = 0; i < args.length; i++) {
            const a = args[i];
            if (a === '--oneline') {
                oneline = true;
            } else if (a === '-n') {
                max = Number(args[++i]);
            } else if (/^-n?[0-9]+$/.test(a)) {
                max = Number(a.replace(/^-n?/, ''));
            } else if (a.startsWith('--max-count=')) {
                max = Number(a.slice(12));
            } else if (a === '--decorate') {
                decorate = true;
            } else if (a === '--no-decorate') {
                decorate = false;
            } else if (a === '--all') {
                all = true;
            } else if (!a.startsWith('-')) {
                revs.push(a);
            }
        }
        let starts;
        if (all) {
            starts = [repo.headCommit(), ...[...repo.refs.keys()].sort().map((r) => repo.refs.get(r))].filter(Boolean);
        } else if (revs.length) {
            starts = revs.map((r) => {
                const id = repo.resolve(r);
                if (!id) {
                    throw fatal(`ambiguous argument '${r}': unknown revision or path not in the working tree.\n` +
                        "Use '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'");
                }
                return id;
            });
        } else {
            const head = repo.headCommit();
            if (!head) {
                throw fatal(`your current branch '${repo.branch()}' does not have any commits yet`);
            }
            starts = [head];
        }
        const ids = repo.walk(starts).slice(0, max);
        const deco = (id) => {
            if (!decorate) {
                return '';
            }
            const names = [];
            const headId = repo.headCommit();
            const branches = [...repo.refs.keys()].filter((r) => r.startsWith('refs/heads/') && repo.refs.get(r) === id)
                .map((r) => r.slice(11)).sort();
            if (id === headId) {
                if (repo.head.detached) {
                    names.push('HEAD');
                } else {
                    names.push(`HEAD -> ${repo.branch()}`);
                    branches.splice(branches.indexOf(repo.branch()), 1);
                }
            }
            const tags = [...repo.refs.keys()].filter((r) => r.startsWith('refs/tags/') && repo.refs.get(r) === id)
                .map((r) => `tag: ${r.slice(10)}`);
            names.push(...branches, ...tags);
            return names.length ? ` (${names.join(', ')})` : '';
        };
        let out = '';
        ids.forEach((id, n) => {
            const c = repo.objects.get(id);
            if (oneline) {
                out += `${repo.short(id)}${deco(id)} ${c.message.split('\n')[0]}\n`;
                return;
            }
            out += `${n ? '\n' : ''}commit ${id}${deco(id)}\n`;
            if (c.parents.length > 1) {
                out += `Merge: ${c.parents.map((p) => repo.short(p)).join(' ')}\n`;
            }
            out += `Author: ${c.author.name} <${c.author.email}>\nDate:   ${logDate(c.author.time)}\n\n`;
            out += c.message.replace(/\n$/, '').split('\n').map((l) => `    ${l}`).join('\n') + '\n';
        });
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
            let out = '';
            if (repo.head.detached) {
                out += `* (HEAD detached at ${repo.short(repo.head.detached)})\n`;
            }
            for (const h of heads) {
                out += `${repo.branch() === h ? '* ' : '  '}${h}\n`;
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
        const names = args.filter((a) => !a.startsWith('-'));
        return switchTo(ctx, repo, names, {create: !!create, detach, command: 'switch'});
    },

    checkout(ctx, args, repo) {
        const dash = args.indexOf('--');
        if (dash >= 0) {
            return restorePaths(ctx, repo, args.slice(dash + 1));
        }
        const create = args.includes('-b') || args.includes('-B');
        const names = args.filter((a) => !a.startsWith('-'));
        if (!create && names.length === 1 && !repo.resolve(names[0]) && repo.index.has(toRepoPath(ctx.shell, repo, names[0]))) {
            return restorePaths(ctx, repo, names);
        }
        return switchTo(ctx, repo, names, {create, detach: false, command: 'checkout'});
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
            if (repo.head.detached) {
                repo.head = {detached: theirs};
            } else {
                repo.refs.set(repo.head.ref, theirs);
            }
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
        // Refuse when local changes are in the way.
        const st = compare(sh, repo);
        const dirty = new Set([...st.staged, ...st.unstaged].map((c) => c.path));
        const touched = [...new Set([...theirFiles.keys(), ...baseFiles.keys()])].filter((p) => {
            const b = baseFiles.get(p);
            const t = theirFiles.get(p);
            return (b && b.hash) !== (t && t.hash);
        });
        const inTheWay = touched.filter((p) => dirty.has(p));
        if (inTheWay.length) {
            throw new GitError('error: Your local changes to the following files would be overwritten by merge:\n' +
                inTheWay.sort(compareBytes).map((p) => `\t${p}\n`).join('') +
                'Please commit your changes or stash them before you merge.\nAborting\n', 1);
        }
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
                const merged = merge3(text(b), text(o), text(t), {ours: 'HEAD', theirs: name});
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
                const deletedIn = o ? name : 'HEAD';
                const modifiedIn = o ? 'HEAD' : name;
                log += `CONFLICT (modify/delete): ${path} deleted in ${deletedIn} and modified in ${modifiedIn}.  ` +
                    `Version ${modifiedIn} of ${path} left in tree.\n`;
                conflicts.push({path, kind: o ? 'UD' : 'DU', content: text(kept), mode: kept.mode, b, o, t});
            }
        }
        // Update the work tree and the index.
        const merged = new Map(result);
        conflicts.forEach((c) => merged.set(c.path, {hash: repo.put({type: 'blob', content: c.content}), mode: c.mode}));
        for (const path of new Set([...ourFiles.keys(), ...merged.keys()])) {
            const now = merged.get(path);
            const before = ourFiles.get(path);
            if (now && (!before || before.hash !== now.hash || before.mode !== now.mode)) {
                checkoutFile(sh, repo, path, now);
            } else if (!now) {
                removeFile(sh, repo, path);
            }
        }
        repo.index = new Map(result);
        for (const c of conflicts) {
            repo.index.set(c.path, {conflict: {kind: c.kind, base: c.b, ours: c.o, theirs: c.t}});
        }
        if (conflicts.length) {
            repo.merge = {head: theirs, message: message ?? defaultMsg};
            ctx.out(log + 'Automatic merge failed; fix conflicts and then commit the result.\n');
            return 1;
        }
        const tree = repo.writeTree(repo.index);
        const who = person(sh, repo);
        const id = repo.put({type: 'commit', tree, parents: [ours, theirs], author: who, committer: who,
            message: cleanup(message ?? defaultMsg)});
        if (repo.head.detached) {
            repo.head = {detached: id};
        } else {
            repo.refs.set(repo.head.ref, id);
        }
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
                const id = repo.resolve(a);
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
        ctx.err(`Switched to a new branch '${name}'\n`);
        return 0;
    }
    const ref = `refs/heads/${name}`;
    if (repo.refs.has(ref) && !o.detach) {
        if (repo.head.ref === ref) {
            ctx.out(keptChanges(sh, repo));
            ctx.err(`Already on '${name}'\n`);
            return 0;
        }
        moveTo(sh, repo, repo.refs.get(ref), 'checkout');
        repo.head = {ref};
        repo.previous = before;
        ctx.out(keptChanges(sh, repo));
        ctx.err(`Switched to branch '${name}'\n`);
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
    ctx.err(`HEAD is now at ${repo.short(id)} ${repo.objects.get(id).message.split('\n')[0]}\n`);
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
        if (sub !== 'init') {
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
