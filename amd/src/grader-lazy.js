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
 * Checks (assertions) of a scenario evaluated on a snapshot. qtype_shelllab\local\verifier is the PHP twin of this
 * module; both are tested on the same fixtures.
 *
 * @module     filter_shelllab/grader-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-bitwise */

import {gitObjectId, utf8} from './engine/sha1-lazy';
import {Ignore} from './engine/git_ignore-lazy';
import {loadPolicy, decide} from './engine/sudoers-lazy';
import {parseYaml, yamlGet} from './engine/yaml-lazy';

export const ASSERTION_TYPES = ['file_exists', 'dir_exists', 'file_not_exists', 'file_content_equals', 'file_content_regex',
    'file_mode', 'file_owner', 'file_acl', 'quota_limits',
    'sudo_allowed', 'service_state', 'disk_partition', 'mounted', 'package_state', 'symlink_target', 'cwd_equals',
    'command_used', 'command_not_used',
    'max_commands',
    'last_exit_code', 'git_branch_exists', 'git_head_branch', 'git_commit_count', 'git_file_tracked',
    'git_file_not_tracked', 'git_clean_working_tree', 'git_merged_into', 'git_tag_exists', 'git_remote_synced',
    'gh_issue', 'gh_pr', 'gh_run', 'file_yaml'];

const ACL_TAGS = {u: 'user', user: 'user', g: 'group', group: 'group', m: 'mask', mask: 'mask', o: 'other', other: 'other'};

/**
 * Format 3 permission bits (0..7) as rwx.
 *
 * @param {number} n
 * @returns {string}
 */
const rwxText = (n) => ((n >= 4) ? 'r' : '-') + ((n % 4 >= 2) ? 'w' : '-') + ((n % 2) ? 'x' : '-');

/**
 * Parse and canonicalise one expected ACL entry like "u:ana:rw" or "default:group:devs:r-x".
 *
 * @param {string} raw
 * @returns {{isDefault: boolean, entry: string}|null}
 */
const parseAclEntry = (raw) => {
    const parts = raw.trim().split(':');
    let isDefault = false;
    if (parts[0] === 'd' || parts[0] === 'default') {
        isDefault = true;
        parts.shift();
    }
    if (parts.length !== 3) {
        return null;
    }
    const tag = ACL_TAGS[parts[0]];
    if (!tag) {
        return null;
    }
    const who = parts[1];
    if ((tag === 'mask' || tag === 'other') && who !== '') {
        return null;
    }
    const p = parts[2];
    let perm = null;
    if (/^[0-7]$/.test(p)) {
        perm = rwxText(parseInt(p, 10));
    } else if (/^[rwx-]{1,3}$/.test(p)) {
        const counts = {r: 0, w: 0, x: 0};
        for (const c of p) {
            if (c !== '-' && ++counts[c] > 1) {
                return null;
            }
        }
        perm = (counts.r ? 'r' : '-') + (counts.w ? 'w' : '-') + (counts.x ? 'x' : '-');
    }
    return perm ? {isDefault, entry: `${tag}:${who}:${perm}`} : null;
};

/**
 * Canonical text of a scalar for comparing YAML values: true, false, null or the string; null for lists and maps.
 *
 * @param {*} v
 * @returns {string|null}
 */
const scalarText = (v) => (v !== null && typeof v === 'object' ? null : String(v));

/**
 * Does a YAML file have the key (a dotted path) and the value that an assertion asks for?
 *
 * @param {string} text
 * @param {Object} a {key, value}
 * @returns {boolean}
 */
const yamlHolds = (text, a) => {
    let data;
    try {
        data = parseYaml(text);
    } catch (e) {
        return false;
    }
    const got = yamlGet(data, String(a.key ?? ''));
    if (got === undefined) {
        return false;
    }
    if (!('value' in a)) {
        return true;
    }
    const actual = scalarText(got);
    return actual !== null && actual === scalarText(a.value);
};

/**
 * The newest item of a list of the simulated GitHub that matches the number, title (contains) or head of an assertion.
 *
 * @param {Array} list
 * @param {Object} a
 * @returns {Object|null}
 */
const hubFind = (list, a) => {
    let found = null;
    for (const item of list) {
        if (a.number !== undefined && a.number !== '' && Number(a.number) !== item.number) {
            continue;
        }
        if (a.title && !String(item.title).toLowerCase().includes(String(a.title).toLowerCase())) {
            continue;
        }
        if (a.head && item.head !== a.head) {
            continue;
        }
        found = item;
    }
    return found;
};

/**
 * Assertions about the simulated GitHub of the remote repository: gh_issue, gh_pr, gh_run.
 *
 * @param {Object} snap
 * @param {Object} a
 * @returns {boolean}
 */
const checkHub = (snap, a) => {
    const holder = (Array.isArray(snap.repos) ? snap.repos : []).find((r) => r.hub);
    if (!holder) {
        return false;
    }
    const hub = holder.hub;
    const state = typeof a.state === 'string' && a.state ? a.state : null;
    if (a.type === 'gh_issue') {
        const issue = hubFind(hub.issues, a);
        return !!issue && (state === null || issue.state === state);
    }
    if (a.type === 'gh_pr') {
        const pr = hubFind(hub.prs, a);
        return !!pr && (state === null || pr.state === state) && (!a.base || pr.base === a.base) &&
            (!a.method || pr.method === a.method) &&
            (!a.reviewer || pr.reviews.some((r) => r.author === a.reviewer && r.state === 'APPROVED'));
    }
    let run = null;
    for (const c of hub.runs) {
        const name = `${c.workflow} ${c.path}`.toLowerCase();
        if ((!a.workflow || name.includes(String(a.workflow).toLowerCase())) && (!a.branch || c.branch === a.branch) &&
            (!a.event || c.event === a.event)) {
            run = c;
        }
    }
    const want = typeof a.conclusion === 'string' && a.conclusion ? a.conclusion : 'success';
    return !!run && run.conclusion === want;
};

/**
 * Check that every comma-separated ACL entry in expected is present on the file snapshot.
 *
 * @param {Object|undefined} f
 * @param {*} expected
 * @returns {boolean}
 */
const checkAcl = (f, expected) => {
    if (!f || f.type === 'link' || typeof expected !== 'string' || expected.trim() === '') {
        return false;
    }
    let access;
    if (typeof f.acl === 'string' && f.acl !== '') {
        access = f.acl.split(',');
    } else {
        const m = parseInt(f.mode, 8);
        access = [
            `user::${rwxText(Math.floor(m / 64) % 8)}`,
            `group::${rwxText(Math.floor(m / 8) % 8)}`,
            `other::${rwxText(m % 8)}`,
        ];
    }
    const def = f.type === 'dir' && typeof f.defaultAcl === 'string' && f.defaultAcl !== '' ? f.defaultAcl.split(',') : [];
    for (const item of expected.split(',')) {
        const parsed = parseAclEntry(item);
        if (!parsed || !(parsed.isDefault ? def : access).includes(parsed.entry)) {
            return false;
        }
    }
    return true;
};

const QUOTA_UNITS = [
    {'': 1, K: 1, M: 1024, G: 1048576, T: 1073741824},
    {'': 1, k: 1e3, m: 1e6, g: 1e9, t: 1e12},
];

/**
 * Check the limits of a user or group: expected is "bsoft bhard isoft ihard" as setquota takes them.
 *
 * @param {Object} snap
 * @param {Object} a assertion with user or group
 * @returns {boolean}
 */
const checkQuota = (snap, a) => {
    const type = typeof a.group === 'string' ? 'group' : 'user';
    const name = a[type];
    const fields = typeof a.expected === 'string' ? a.expected.trim().split(/\s+/) : [];
    if (typeof name !== 'string' || name === '' || fields.length !== 4) {
        return false;
    }
    const list = Array.isArray(snap.quotas) ? snap.quotas : [];
    const record = list.find((q) => q && q.type === type && q.name === name) || {bsoft: 0, bhard: 0, isoft: 0, ihard: 0};
    return ['bsoft', 'bhard', 'isoft', 'ihard'].every((key, i) => {
        const m = /^([0-9]{1,12})([A-Za-z]?)$/.exec(fields[i]);
        const units = QUOTA_UNITS[i < 2 ? 0 : 1];
        return !!m && Object.prototype.hasOwnProperty.call(units, m[2]) && Number(m[1]) * units[m[2]] === record[key];
    });
};

/**
 * Check a service: expected holds one or two of "active", "inactive" or "failed" and "enabled" or "disabled".
 *
 * @param {Object} snap
 * @param {Object} a assertion with service
 * @returns {boolean}
 */
const checkService = (snap, a) => {
    const name = typeof a.service === 'string' ? a.service.replace(/\.service$/, '') : '';
    const words = typeof a.expected === 'string' ? a.expected.trim().split(/\s+/) : [];
    const list = Array.isArray(snap.services) ? snap.services : [];
    const record = list.find((s) => s && s.name === name);
    if (!record || words[0] === '') {
        return false;
    }
    return words.length > 0 && words.every((w) => {
        if (w === 'enabled' || w === 'disabled') {
            return record.enabled === (w === 'enabled');
        }
        return ['active', 'inactive', 'failed'].includes(w) && record.active === w;
    });
};

/**
 * May a user run a command with sudo under the rules in the files of the snapshot? The command is written with its
 * full path; expected false asks that the user may not run it.
 *
 * @param {Object} snap
 * @param {Object} a assertion with user, command, [runas], [expected]
 * @returns {boolean}
 */
const checkSudo = (snap, a) => {
    const words = typeof a.command === 'string' ? a.command.trim().split(/ +/) : [''];
    if (typeof a.user !== 'string' || a.user === '' || !words[0].startsWith('/')) {
        return false;
    }
    const files = snap.files || {};
    const entry = (path) => (Object.prototype.hasOwnProperty.call(files, path) ? files[path] : null);
    const content = (path) => {
        const f = entry(path);
        return f && f.type === 'file' ? String(f.content ?? '') : '';
    };
    const records = (path) => content(path).split('\n').map((line) => line.split(':'));
    const account = records('/etc/passwd').find((r) => r[0] === a.user);
    let allowed = false;
    if (account) {
        const groups = records('/etc/group')
            .filter((r) => r[2] === account[3] || String(r[3] ?? '').split(',').includes(a.user))
            .map((r) => r[0]);
        const policy = loadPolicy({
            read: (path) => {
                const f = entry(path);
                return f && f.type === 'file' && !(parseInt(f.mode, 8) & 2) ? String(f.content ?? '') : null;
            },
            list: (dir) => Object.keys(files)
                .filter((p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes('/'))
                .map((p) => p.slice(dir.length + 1)),
        });
        allowed = decide(policy, {user: a.user, groups, host: String(snap.hostname ?? '')}, {
            runas: typeof a.runas === 'string' && a.runas !== '' ? a.runas : 'root',
            path: words[0],
            args: words.slice(1),
            builtin: /^\/(usr\/)?s?bin\/[^/]+$/.test(words[0]) && !entry(words[0]),
        }).allowed;
    }
    return allowed === (a.expected !== false && a.expected !== 'false');
};

/**
 * Check a partition: expected holds words like "500M" (exact size), "ext4", "vfat", "swap", "unformatted",
 * "label=data", "active" (swap in use), "gpt" (the kind of table), "extended" or "logical".
 *
 * @param {Object} snap
 * @param {Object} a assertion with device
 * @returns {boolean}
 */
const checkPartition = (snap, a) => {
    const words = typeof a.expected === 'string' ? a.expected.trim().split(/\s+/) : [];
    const list = Array.isArray(snap.disks) ? snap.disks : [];
    const record = list.find((p) => p && p.device === a.device);
    if (!record || words.length === 0) {
        return false;
    }
    return words.every((w) => {
        const size = /^([0-9]{1,9})([KMG])$/.exec(w);
        if (size) {
            return record.sectors === Number(size[1]) * {K: 2, M: 2048, G: 2097152}[size[2]];
        }
        if (w === 'ext4' || w === 'vfat' || w === 'swap') {
            return record.fstype === w;
        }
        if (w === 'active') {
            return record.mountpoint === '[SWAP]';
        }
        if (w === 'gpt') {
            return record.table === 'gpt';
        }
        if (w === 'extended') {
            return record.table === 'dos' && (record.type === '5' || record.type === '85');
        }
        if (w === 'logical') {
            return record.table === 'dos' && Number((/[0-9]+$/.exec(record.device) || [0])[0]) > 4;
        }
        if (w === 'unformatted') {
            return record.fstype === '';
        }
        return w.startsWith('label=') && record.label === w.slice(6);
    });
};

/**
 * Check a package: expected is "installed" or "removed".
 *
 * @param {Object} snap
 * @param {Object} a assertion with package
 * @returns {boolean}
 */
const checkPackage = (snap, a) => {
    if (!Array.isArray(snap.packages) || typeof a.package !== 'string' || a.package === '') {
        return false;
    }
    const installed = snap.packages.includes(a.package);
    return a.expected === 'installed' ? installed : a.expected === 'removed' && !installed;
};

/**
 * Check that a partition (the one given, or any) is mounted on a directory.
 *
 * @param {Object} snap
 * @param {Object} a assertion with path and optionally device
 * @returns {boolean}
 */
const checkMounted = (snap, a) => {
    if (typeof a.path !== 'string' || a.path === '') {
        return false;
    }
    const list = Array.isArray(snap.disks) ? snap.disks : [];
    return list.some((p) => p && p.mountpoint === norm(a.path) && (typeof a.device !== 'string' || p.device === a.device));
};

/**
 * Normalise a path (no "." or "..", no trailing slash).
 *
 * @param {string} path
 * @returns {string}
 */
const norm = (path) => {
    const parts = [];
    for (const p of String(path).split('/')) {
        if (p === '' || p === '.') {
            continue;
        }
        if (p === '..') {
            parts.pop();
        } else {
            parts.push(p);
        }
    }
    return '/' + parts.join('/');
};

/**
 * Names of the commands of a command line (first word of every pipeline part).
 *
 * @param {string} line
 * @returns {string[]}
 */
export const commandNames = (line) => String(line).split(/\|\||&&|[|;&\n]/)
    .map((part) => part.trim().replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*/, '').split(/\s+/)[0])
    .filter((name) => name);

/**
 * The repository an assertion refers to.
 *
 * @param {Object} snap
 * @param {Object} a
 * @returns {Object|null}
 */
const repoOf = (snap, a) => {
    const repos = Array.isArray(snap.repos) ? snap.repos : [];
    if (typeof a.repo === 'string') {
        return repos.find((r) => r.root === norm(a.repo)) || null;
    }
    return repos.find((r) => !r.bare) || repos[0] || null;
};

/**
 * Commit id a branch or HEAD points to.
 *
 * @param {Object} repo
 * @param {string} [name] branch, or HEAD when empty
 * @returns {string|null}
 */
const tipOf = (repo, name) => {
    if (!name || name === 'HEAD') {
        if (repo.head && repo.head.detached) {
            return repo.head.detached;
        }
        return repo.head && repo.refs[repo.head.ref] ? repo.refs[repo.head.ref] : null;
    }
    return repo.refs[`refs/heads/${name}`] || null;
};

/**
 * All ancestors of a commit, itself included.
 *
 * @param {Object} repo
 * @param {string|null} id
 * @returns {Set<string>}
 */
const ancestors = (repo, id) => {
    const seen = new Set();
    const stack = id ? [id] : [];
    while (stack.length) {
        const c = stack.pop();
        const obj = repo.objects[c];
        if (seen.has(c) || !obj || obj.type !== 'commit') {
            continue;
        }
        seen.add(c);
        stack.push(...obj.parents);
    }
    return seen;
};

/**
 * Files of a tree: path => blob id.
 *
 * @param {Object} repo
 * @param {string} treeId
 * @param {string} [prefix]
 * @returns {Object}
 */
const treeFiles = (repo, treeId, prefix = '') => {
    const out = {};
    const tree = repo.objects[treeId];
    if (!tree || tree.type !== 'tree') {
        return out;
    }
    for (const e of tree.entries) {
        if (e.mode === '40000') {
            Object.assign(out, treeFiles(repo, e.hash, `${prefix}${e.name}/`));
        } else {
            out[prefix + e.name] = e.hash;
        }
    }
    return out;
};

/**
 * The ignore rules of a repository in a snapshot (.gitignore files, .git/info/exclude, core.excludesFile or
 * ~/.config/git/ignore), read through a read-only view of the snapshot files.
 *
 * @param {Object} snap
 * @param {Object} repo
 * @returns {Ignore}
 */
const ignoreOf = (snap, repo) => {
    const files = snap.files || {};
    const user = typeof snap.user === 'string' && snap.user ? snap.user : 'student';
    const exclude = `${repo.root === '/' ? '' : repo.root}/.git/info/exclude`;
    const lookup = (path) => {
        if (norm(path) === exclude) {
            return typeof repo.exclude === 'string' ? {type: 'file', content: repo.exclude} : null;
        }
        return files[norm(path)] || null;
    };
    const shell = {
        env: {HOME: user === 'root' ? '/root' : `/home/${user}`},
        vfs: {lookup: (path) => ({node: lookup(path)})},
    };
    return new Ignore(shell, {root: repo.root, config: repo.config || {}});
};

/**
 * Is the work tree of a repository identical to HEAD (no staged, unstaged or untracked changes)? Untracked files that
 * the ignore rules ignore do not count, as in git status.
 *
 * @param {Object} snap
 * @param {Object} repo
 * @returns {boolean}
 */
const cleanTree = (snap, repo) => {
    if (repo.merge) {
        return false;
    }
    const head = tipOf(repo, 'HEAD');
    const committed = head ? treeFiles(repo, repo.objects[head].tree) : {};
    const index = repo.index || {};
    const prefix = repo.root === '/' ? '/' : `${repo.root}/`;
    const work = {};
    for (const [path, f] of Object.entries(snap.files)) {
        if (!path.startsWith(prefix) || f.type === 'dir') {
            continue;
        }
        const rel = path.slice(prefix.length);
        if (rel === '.git' || rel.startsWith('.git/')) {
            continue;
        }
        work[rel] = gitObjectId('blob', utf8(f.type === 'link' ? f.target : f.content));
    }
    const keys = new Set([...Object.keys(committed), ...Object.keys(index), ...Object.keys(work)]);
    let ign = null;
    for (const k of keys) {
        const i = index[k];
        if (!i && committed[k] === undefined) {
            ign = ign || ignoreOf(snap, repo);
            if (ign.ignored(k, false)) {
                continue;
            }
        }
        if (!i || i.conflict || i.hash !== committed[k] || work[k] !== committed[k]) {
            return false;
        }
    }
    return true;
};

/**
 * Evaluate one assertion.
 *
 * @param {Object} snap
 * @param {Object} a
 * @returns {boolean}
 */
export const check = (snap, a) => {
    const files = snap.files || {};
    const f = typeof a.path === 'string' ? files[norm(a.path)] : undefined;
    const history = Array.isArray(snap.history) ? snap.history : [];
    switch (a.type) {
        case 'file_exists':
            return !!f && f.type === 'file';
        case 'dir_exists':
            return !!f && f.type === 'dir';
        case 'file_not_exists':
            return !f;
        case 'file_content_equals': {
            if (!f || f.type !== 'file') {
                return false;
            }
            const trim = (s) => (a.trim === false ? s : s.replace(/\s+$/, ''));
            return trim(f.content) === trim(String(a.expected ?? ''));
        }
        case 'gh_issue':
        case 'gh_pr':
        case 'gh_run':
            return checkHub(snap, a);
        case 'file_yaml':
            return !!f && f.type === 'file' && yamlHolds(f.content, a);
        case 'file_content_regex':
            try {
                const flags = a.flags === 'i' ? 'mi' : 'm';
                return !!f && f.type === 'file' && new RegExp(String(a.pattern ?? ''), flags).test(f.content);
            } catch (e) {
                return false;
            }
        case 'file_mode':
            return !!f && parseInt(f.mode, 8) === parseInt(String(a.expected ?? ''), 8);
        case 'file_owner':
            return !!f && f.owner === a.expected;
        case 'file_acl':
            return checkAcl(f, a.expected);
        case 'quota_limits':
            return checkQuota(snap, a);
        case 'sudo_allowed':
            return checkSudo(snap, a);
        case 'service_state':
            return checkService(snap, a);
        case 'disk_partition':
            return checkPartition(snap, a);
        case 'mounted':
            return checkMounted(snap, a);
        case 'package_state':
            return checkPackage(snap, a);
        case 'symlink_target':
            return !!f && f.type === 'link' && f.target === a.expected;
        case 'cwd_equals':
            return norm(snap.cwd || '/') === norm(a.expected || '/');
        case 'command_used':
        case 'command_not_used': {
            let used;
            if (typeof a.pattern === 'string') {
                try {
                    const re = new RegExp(a.pattern);
                    used = history.some((line) => re.test(line));
                } catch (e) {
                    used = false;
                }
            } else {
                used = history.some((line) => commandNames(line).includes(a.command));
            }
            return a.type === 'command_used' ? used : !used;
        }
        case 'max_commands':
            return history.length <= Number(a.max ?? a.expected ?? 0);
        case 'last_exit_code':
            return Number(snap.status) === Number(a.expected ?? 0);
        default:
            break;
    }
    const repo = repoOf(snap, a);
    if (!repo) {
        return false;
    }
    switch (a.type) {
        case 'git_branch_exists':
            return !!repo.refs[`refs/heads/${a.branch}`];
        case 'git_tag_exists':
            return !!repo.refs[`refs/tags/${a.tag}`];
        case 'git_head_branch':
            return !!repo.head && repo.head.ref === `refs/heads/${a.branch}`;
        case 'git_commit_count': {
            const n = ancestors(repo, tipOf(repo, a.branch)).size;
            if (a.min !== undefined || a.max !== undefined) {
                return n >= Number(a.min ?? 0) && n <= Number(a.max ?? Infinity);
            }
            return n === Number(a.expected);
        }
        case 'git_file_tracked': {
            const tip = tipOf(repo, a.branch);
            return !!tip && treeFiles(repo, repo.objects[tip].tree)[String(a.file ?? '')] !== undefined;
        }
        case 'git_file_not_tracked': {
            const tip = tipOf(repo, a.branch);
            return !!tip && treeFiles(repo, repo.objects[tip].tree)[String(a.file ?? '')] === undefined;
        }
        case 'git_clean_working_tree':
            return cleanTree(snap, repo);
        case 'git_merged_into': {
            const from = tipOf(repo, a.branch);
            const into = tipOf(repo, a.into || 'HEAD');
            return !!from && !!into && ancestors(repo, into).has(from);
        }
        case 'git_remote_synced': {
            const remoteName = typeof a.remote === 'string' && a.remote ? a.remote : 'origin';
            const headBranch = repo.head && repo.head.ref ? repo.head.ref.replace(/^refs\/heads\//, '') : 'main';
            const branchName = typeof a.branch === 'string' && a.branch ? a.branch : headBranch;
            const localTip = tipOf(repo, branchName);
            const url = repo.remotes && repo.remotes[remoteName];
            if (!localTip || typeof url !== 'string') {
                return false;
            }
            const remoteRoot = url.startsWith('/') ? norm(url) : norm(`${repo.root}/${url}`);
            const repos = Array.isArray(snap.repos) ? snap.repos : [];
            const remoteRepo = repos.find((r) => r.root === remoteRoot);
            if (!remoteRepo) {
                return false;
            }
            const remoteTip = remoteRepo.refs && remoteRepo.refs[`refs/heads/${branchName}`];
            return !!remoteTip && ancestors(remoteRepo, remoteTip).has(localTip);
        }
        default:
            return false;
    }
};

/**
 * Grade a snapshot.
 *
 * @param {Object} snap
 * @param {Array<Object>} assertions
 * @returns {{fraction: number, results: Array<{index: number, type: string, passed: boolean, weight: number}>}}
 */
export const grade = (snap, assertions) => {
    const results = (assertions || []).map((a, index) => {
        const weight = Number(a.weight ?? 1);
        return {index, type: a.type, passed: ASSERTION_TYPES.includes(a.type) && check(snap, a), weight: weight > 0 ? weight : 0};
    });
    const total = results.reduce((s, r) => s + r.weight, 0);
    const got = results.reduce((s, r) => s + (r.passed ? r.weight : 0), 0);
    return {fraction: total > 0 ? got / total : 0, results};
};
