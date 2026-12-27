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
 * The shelllab-v1 scenario: parsing with defaults and building the starting state of a shell.
 *
 * @module     filter_shelllab/config-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {Shell, DEFAULT_CLOCK, DEFAULT_STEPS} from './engine/shell-lazy';
import {DEFAULT_LIMITS} from './engine/vfs-lazy';
import {applyPreset, PRESETS} from './presets-lazy';
import {seedHub} from './engine/github-lazy';

export const SCHEMA = 'shelllab-v1';
export const MODES = ['linux', 'git'];
const NAME = /^[a-z_][a-z0-9_-]{0,31}$/;

/**
 * Quote a word for the shell.
 *
 * @param {string} text
 * @returns {string}
 */
export const shellQuote = (text) => `'${String(text).replace(/'/g, "'\\''")}'`;

/**
 * A complete scenario with every field present.
 *
 * @param {Object} [input]
 * @returns {Object}
 */
export const normalise = (input) => {
    let raw = input && typeof input === 'object' ? input : {};
    // A preset is applied once; the normalised scenario keeps its id for the task text.
    if (!raw.presetApplied) {
        raw = applyPreset(raw);
    }
    const preset = typeof raw.preset === 'string' && PRESETS[raw.preset] ? raw.preset : null;
    const user = typeof raw.user === 'string' && NAME.test(raw.user) ? raw.user : 'student';
    const home = user === 'root' ? '/root' : `/home/${user}`;
    const num = (v, d, max) => (Number.isInteger(v) && v > 0 ? Math.min(v, max) : d);
    const limits = raw.limits && typeof raw.limits === 'object' ? raw.limits : {};
    const files = {};
    if (raw.files && typeof raw.files === 'object') {
        for (const [path, f] of Object.entries(raw.files)) {
            if (typeof path !== 'string' || !path.startsWith('/')) {
                continue;
            }
            let entry = f && typeof f === 'object' ? f : {};
            if (typeof f === 'string') {
                entry = {content: f};
            }
            files[path] = {
                type: ['file', 'dir', 'link'].includes(entry.type) ? entry.type : 'file',
                content: typeof entry.content === 'string' ? entry.content : '',
                target: typeof entry.target === 'string' ? entry.target : '',
                mode: typeof entry.mode === 'string' && /^[0-7]{3,4}$/.test(entry.mode) ? entry.mode : null,
                owner: typeof entry.owner === 'string' && NAME.test(entry.owner) ? entry.owner : user,
            };
        }
    }
    const ui = raw.ui && typeof raw.ui === 'object' ? raw.ui : {};
    const mode = MODES.includes(raw.mode) ? raw.mode : 'linux';
    return {
        schema: SCHEMA,
        mode,
        preset,
        presetApplied: preset !== null,
        user,
        hostname: typeof raw.hostname === 'string' && /^[A-Za-z0-9-]{1,32}$/.test(raw.hostname) ? raw.hostname : 'lab01',
        cwd: typeof raw.cwd === 'string' && raw.cwd.startsWith('/') ? raw.cwd : home,
        clock: Number.isInteger(raw.clock) && raw.clock > 0 ? raw.clock : DEFAULT_CLOCK,
        limits: {
            steps: num(limits.steps, DEFAULT_STEPS, 1000000),
            files: num(limits.files, DEFAULT_LIMITS.files, 20000),
            bytes: num(limits.bytes, DEFAULT_LIMITS.bytes, 8388608),
            fileBytes: num(limits.fileBytes, DEFAULT_LIMITS.fileBytes, 1048576),
        },
        files,
        git: raw.git && typeof raw.git === 'object' ? raw.git : null,
        services: raw.services && typeof raw.services === 'object' ? raw.services : null,
        disks: raw.disks && typeof raw.disks === 'object' ? raw.disks : null,
        packages: raw.packages && typeof raw.packages === 'object' ? raw.packages : null,
        ui: {
            showFileTree: ui.showFileTree !== false,
            showGitGraph: typeof ui.showGitGraph === 'boolean' ? ui.showGitGraph : mode === 'git',
            showRemote: typeof ui.showRemote === 'boolean' ? ui.showRemote : !!(raw.git && raw.git.remote && raw.git.remote.hub),
            showCheatSheet: ui.showCheatSheet !== false,
        },
        assertions: Array.isArray(raw.assertions) ? raw.assertions : [],
    };
};

/**
 * Parse the JSON of an embed.
 *
 * @param {string|null} json
 * @returns {Object|null} the normalised scenario, or null when it is not a shelllab-v1 scenario
 */
export const parseConfig = (json) => {
    if (typeof json !== 'string' || json.trim() === '') {
        return null;
    }
    try {
        const data = JSON.parse(json);
        if (!data || typeof data !== 'object' || data.schema !== SCHEMA) {
            return null;
        }
        return normalise(data);
    } catch (e) {
        return null;
    }
};

/**
 * Build a shell in the starting state of a scenario.
 *
 * Setup commands (files, the Git history) do not count as the student's commands: the history is empty and
 * startClock marks the moment the student starts.
 *
 * @param {Object} config normalised scenario
 * @param {Object} [options] tty, columns, t (passed to the Shell)
 * @returns {Shell}
 */
export const buildShell = (config, options = {}) => {
    const cfg = normalise(config);
    const sh = new Shell(Object.assign({}, options, {
        user: cfg.user, hostname: cfg.hostname, clock: cfg.clock, limits: cfg.limits,
    }));
    const vfs = sh.vfs;
    const asUser = {uid: vfs.uid, gid: vfs.gid};
    vfs.uid = 0;
    vfs.gid = 0;
    const paths = Object.keys(cfg.files).sort();
    const ensureDir = (dir, owner) => {
        let path = '';
        for (const part of dir.split('/').filter(Boolean)) {
            path += `/${part}`;
            if (!vfs.exists(path, '/', false)) {
                const node = vfs.mkdir(path, '/', 0o755);
                const u = sh.users[owner] || sh.users[cfg.user];
                node.uid = u.uid;
                node.gid = u.gid;
            }
        }
    };
    for (const path of paths) {
        const f = cfg.files[path];
        if (!sh.users[f.owner]) {
            sh.addUser(f.owner, 1001 + Object.keys(sh.users).length);
        }
        const u = sh.users[f.owner];
        ensureDir(path.slice(0, path.lastIndexOf('/')) || '/', f.owner);
        let node;
        if (f.type === 'dir') {
            ensureDir(path, f.owner);
            node = vfs.get(path, '/');
        } else if (f.type === 'link') {
            node = vfs.symlink(f.target, path, '/');
        } else {
            node = vfs.writeFile(path, '/', f.content);
            node.mode = 0o644;
        }
        node.uid = u.uid;
        node.gid = u.gid;
        if (f.mode && f.type !== 'link') {
            node.mode = parseInt(f.mode, 8);
        }
    }
    vfs.uid = asUser.uid;
    vfs.gid = asUser.gid;
    if (cfg.git) {
        loadGit(sh, cfg);
    }
    sh.services.setup(cfg.services);
    sh.disks.setup(cfg.disks);
    sh.packages.setup(cfg.packages);
    try {
        if (vfs.get(cfg.cwd, '/').type === 'dir') {
            sh.cwd = cfg.cwd;
            sh.env.PWD = cfg.cwd;
        }
    } catch (e) {
        // The working directory does not exist: stay in the home directory.
    }
    sh.history = [];
    sh.lines = 0;
    sh.status = 0;
    sh.startClock = sh.clock;
    return sh;
};

/**
 * Create the starting Git repository of a scenario by running its history steps.
 *
 * @param {Shell} sh
 * @param {Object} cfg
 */
const loadGit = (sh, cfg) => {
    const git = cfg.git;
    const root = typeof git.path === 'string' && git.path.startsWith('/') ? git.path : sh.env.HOME;
    if (git.author && typeof git.author === 'object') {
        sh.gitAuthor = {name: String(git.author.name || 'Student'), email: String(git.author.email || 'student@shelllab.local')};
    }
    const saved = sh.cwd;
    // The setup pushes are not the student's: no workflow runs from them.
    const hooks = sh.gitHooks;
    sh.gitHooks = null;
    const run = (line) => sh.run(line);
    run(`mkdir -p ${shellQuote(root)}`);
    sh.cwd = root;
    run('git init -q');
    for (const step of Array.isArray(git.history) ? git.history : []) {
        if (!step || typeof step !== 'object') {
            continue;
        }
        if (typeof step.branch === 'string') {
            run(`git branch ${shellQuote(step.branch)}`);
        } else if (typeof step.switch === 'string') {
            run(`git switch -q ${shellQuote(step.switch)}`);
        } else if (typeof step.merge === 'string') {
            run(`git merge -q --no-edit ${shellQuote(step.merge)}`);
        } else if (typeof step.tag === 'string') {
            if (typeof step.message === 'string') {
                run(`git tag -a ${shellQuote(step.tag)} -m ${shellQuote(step.message)}`);
            } else {
                run(`git tag ${shellQuote(step.tag)}`);
            }
        } else if (step.worktree && typeof step.worktree === 'object') {
            for (const [rel, content] of Object.entries(step.worktree)) {
                const path = `${root}/${rel}`;
                const dir = path.slice(0, path.lastIndexOf('/'));
                run(`mkdir -p ${shellQuote(dir)}`);
                if (content === null) {
                    run(`rm -f ${shellQuote(path)}`);
                } else {
                    sh.vfs.writeFile(path, '/', String(content));
                }
            }
        } else if (typeof step.commit === 'string') {
            for (const [rel, content] of Object.entries(step.files || {})) {
                const path = `${root}/${rel}`;
                const dir = path.slice(0, path.lastIndexOf('/'));
                run(`mkdir -p ${shellQuote(dir)}`);
                if (content === null) {
                    run(`rm -f ${shellQuote(path)}`);
                } else {
                    sh.vfs.writeFile(path, '/', String(content));
                }
            }
            run('git add -A');
            run(`git commit -q --allow-empty -m ${shellQuote(step.commit)}`);
        }
    }
    if (git.remote && typeof git.remote === 'object' && typeof git.remote.path === 'string') {
        const rname = typeof git.remote.name === 'string' && git.remote.name ? git.remote.name : 'origin';
        const rpath = git.remote.path;
        const asUser = {uid: sh.vfs.uid, gid: sh.vfs.gid};
        const u = sh.users[cfg.user];
        sh.vfs.uid = 0;
        sh.vfs.gid = 0;
        let dir = '';
        for (const part of rpath.split('/').filter(Boolean)) {
            dir += `/${part}`;
            if (!sh.vfs.exists(dir, '/', false)) {
                const node = sh.vfs.mkdir(dir, '/', 0o755);
                if (u) {
                    node.uid = u.uid;
                    node.gid = u.gid;
                }
            }
        }
        sh.vfs.uid = asUser.uid;
        sh.vfs.gid = asUser.gid;
        run(`git init -q --bare ${shellQuote(rpath)}`);
        run(`git remote add ${shellQuote(rname)} ${shellQuote(rpath)}`);
        const repo = sh.repos.get(root);
        const cur = repo ? repo.branch() : 'main';
        const heads = repo ? [...repo.refs.keys()].filter((r) => r.startsWith('refs/heads/')).map((r) => r.slice(11)) : [];
        for (const b of heads) {
            run(`git push -q ${b === cur ? '-u ' : ''}${shellQuote(rname)} ${shellQuote(b)}`);
        }
        if (Array.isArray(git.remote.ahead) && git.remote.ahead.length) {
            const tmp = '/tmp/.shelllab-remote-setup';
            const defBranch = sh.repos.get(rpath) ? sh.repos.get(rpath).branch() || 'main' : 'main';
            run(`git clone -q ${shellQuote(rpath)} ${shellQuote(tmp)}`);
            sh.cwd = tmp;
            const savedAuthor = sh.gitAuthor;
            for (const step of git.remote.ahead) {
                if (step.author) {
                    sh.gitAuthor = step.author;
                }
                if (typeof step.branch === 'string') {
                    run(`git switch -q ${shellQuote(defBranch)}`);
                    run(`git switch -q -c ${shellQuote(step.branch)} 2>/dev/null || git switch -q ${shellQuote(step.branch)}`);
                }
                for (const [rel, content] of Object.entries(step.files || {})) {
                    const path = `${tmp}/${rel}`;
                    const dir = path.slice(0, path.lastIndexOf('/'));
                    run(`mkdir -p ${shellQuote(dir)}`);
                    sh.vfs.writeFile(path, '/', String(content));
                }
                run('git add -A');
                run(`git commit -q --allow-empty -m ${shellQuote(step.commit || 'Remote update')}`);
                if (typeof step.branch === 'string') {
                    run(`git push -q origin ${shellQuote(step.branch)}`);
                }
            }
            run(`git switch -q ${shellQuote(defBranch)}`);
            run('git push -q');
            sh.gitAuthor = savedAuthor;
            sh.cwd = root;
            run(`rm -rf ${shellQuote(tmp)}`);
            sh.repos.delete(tmp);
        }
    }
    sh.gitHooks = hooks;
    if (git.remote && typeof git.remote === 'object' && git.remote.hub && typeof git.remote.hub === 'object') {
        seedHub(sh, git.remote.path, git.remote.hub);
    }
    sh.cwd = saved;
};
