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
 * Git remote subcommands (phase 2, part B): clone, remote, fetch, pull, push, and ahead/behind tracking.
 *
 * @module     filter_shelllab/engine/git_remote-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {compareBytes, normalizePath} from './vfs-lazy';

/**
 * Count commits ahead and behind between two commit ids.
 *
 * @param {Object} repo
 * @param {string|null} local
 * @param {string|null} remote
 * @returns {{ahead: number, behind: number}}
 */
export const aheadBehind = (repo, local, remote) => {
    if (!local || !remote || local === remote) {
        return {ahead: 0, behind: 0};
    }
    const locAnc = repo.ancestors(local);
    const remAnc = repo.ancestors(remote);
    let ahead = 0;
    for (const id of locAnc) {
        if (!remAnc.has(id)) {
            ahead++;
        }
    }
    let behind = 0;
    for (const id of remAnc) {
        if (!locAnc.has(id)) {
            behind++;
        }
    }
    return {ahead, behind};
};

/**
 * Upstream tracking lines for long git status.
 *
 * @param {Object} repo
 * @returns {string}
 */
export const upstreamStatus = (repo) => {
    const b = repo.branch();
    if (!b || !repo.upstream[b]) {
        return '';
    }
    const up = repo.upstream[b];
    const tracking = `${up.remote}/${up.branch}`;
    const remoteId = repo.refs.get(`refs/remotes/${tracking}`);
    const localId = repo.headCommit();
    if (!remoteId || !localId) {
        return '';
    }
    const {ahead, behind} = aheadBehind(repo, localId, remoteId);
    if (ahead === 0 && behind === 0) {
        return `Your branch is up to date with '${tracking}'.\n\n`;
    }
    if (ahead > 0 && behind === 0) {
        return `Your branch is ahead of '${tracking}' by ${ahead} commit${ahead === 1 ? '' : 's'}.\n` +
            '  (use "git push" to publish your local commits)\n\n';
    }
    if (behind > 0 && ahead === 0) {
        return `Your branch is behind '${tracking}' by ${behind} commit${behind === 1 ? '' : 's'}, and can be fast-forwarded.\n` +
            '  (use "git pull" to update your local branch)\n\n';
    }
    return `Your branch and '${tracking}' have diverged,\n` +
        `and have ${ahead} and ${behind} different commits each, respectively.\n` +
        '  (use "git pull" if you want to integrate the remote branch with yours)\n\n';
};

/**
 * Copy all objects from one repository into another.
 *
 * @param {Object} src
 * @param {Object} dst
 */
const copyObjects = (src, dst) => {
    for (const [id, obj] of src.objects) {
        if (!dst.objects.has(id)) {
            dst.objects.set(id, obj);
        }
    }
};

/**
 * Build remote subcommands using helpers from git_engine.
 *
 * @param {Object} H helpers
 * @returns {Object} subcommand name => implementation
 */
export const remoteCommands = (H) => {
    const {Repo, GitError, fatal, checkoutFile, setHead, SUB} = H;

    const resolveRemoteRepo = (sh, url, baseDir) => {
        const abs = normalizePath(url, baseDir);
        const found = sh.repos.get(abs);
        if (!found) {
            throw new GitError(`fatal: '${url}' does not appear to be a git repository\n` +
                'fatal: Could not read from remote repository.\n\n' +
                'Please make sure you have the correct access rights\nand the repository exists.\n');
        }
        return {repo: found, abs};
    };

    const getRemote = (sh, repo, name) => {
        const url = repo.remotes[name];
        if (!url) {
            throw fatal(`'${name}' does not appear to be a git repository\n` +
                'fatal: Could not read from remote repository.\n\n' +
                'Please make sure you have the correct access rights\nand the repository exists.');
        }
        const {repo: target} = resolveRemoteRepo(sh, url, repo.root);
        return {url, target};
    };

    const doFetch = (ctx, repo, remoteName, quiet) => {
        const sh = ctx.shell;
        const {url, target} = getRemote(sh, repo, remoteName);
        copyObjects(target, repo);
        const lines = [];
        const heads = [...target.refs.keys()].filter((r) => r.startsWith('refs/heads/')).sort(compareBytes);
        for (const r of heads) {
            const b = r.slice(11);
            const tip = target.refs.get(r);
            const localRef = `refs/remotes/${remoteName}/${b}`;
            const old = repo.refs.get(localRef);
            if (old !== tip) {
                repo.refs.set(localRef, tip);
                if (!old) {
                    lines.push(` * [new branch]      ${b.padEnd(10)} -> ${remoteName}/${b}\n`);
                } else {
                    lines.push(`   ${repo.short(old)}..${repo.short(tip)}  ${b.padEnd(10)} -> ${remoteName}/${b}\n`);
                }
            }
        }
        for (const r of [...target.refs.keys()].filter((k) => k.startsWith('refs/tags/')).sort(compareBytes)) {
            if (!repo.refs.has(r)) {
                repo.refs.set(r, target.refs.get(r));
                const t = r.slice(10);
                lines.push(` * [new tag]         ${t.padEnd(10)} -> ${t}\n`);
            }
        }
        if (!quiet && lines.length) {
            ctx.err(`From ${url}\n${lines.join('')}`);
        }
        return {url, target};
    };

    const ensureDirs = (vfs, abs) => {
        let p = '';
        for (const part of abs.split('/').filter(Boolean)) {
            p += `/${part}`;
            if (!vfs.exists(p, '/')) {
                vfs.mkdir(p, '/');
            }
        }
    };

    return {
        clone(ctx, args) {
            const sh = ctx.shell;
            let quiet = false;
            let branchArg = null;
            const pos = [];
            for (let i = 0; i < args.length; i++) {
                const a = args[i];
                if (a === '-q' || a === '--quiet') {
                    quiet = true;
                } else if (a === '-b' || a === '--branch') {
                    branchArg = args[++i];
                } else if (!a.startsWith('-')) {
                    pos.push(a);
                }
            }
            if (!pos.length) {
                throw fatal('You must specify a repository to clone.');
            }
            const url = pos[0];
            const {repo: src, abs: srcAbs} = resolveRemoteRepo(sh, url, sh.cwd);
            const fallbackName = url.replace(/\/+$/, '').split('/').pop().replace(/\.git$/, '') || 'repo';
            const dirName = pos[1] || fallbackName;
            const targetRoot = normalizePath(dirName, sh.cwd);
            if (sh.vfs.exists(targetRoot, '/', false)) {
                const node = sh.vfs.get(targetRoot, '/');
                if (node.type !== 'dir' || node.children.size > 0) {
                    throw fatal(`destination path '${dirName}' already exists and is not an empty directory.`);
                }
            } else {
                ensureDirs(sh.vfs, targetRoot);
            }
            if (!quiet) {
                ctx.err(`Cloning into '${dirName}'...\n`);
            }
            sh.vfs.mkdir(`${targetRoot}/.git`, '/');
            const repo = new Repo(targetRoot);
            copyObjects(src, repo);
            repo.remotes.origin = srcAbs;
            const heads = [...src.refs.keys()].filter((r) => r.startsWith('refs/heads/')).sort(compareBytes);
            for (const r of heads) {
                repo.refs.set(`refs/remotes/origin/${r.slice(11)}`, src.refs.get(r));
            }
            for (const r of [...src.refs.keys()].filter((k) => k.startsWith('refs/tags/'))) {
                repo.refs.set(r, src.refs.get(r));
            }
            const defBranch = branchArg || src.branch() || 'main';
            repo.head = {ref: `refs/heads/${defBranch}`};
            const tip = src.refs.get(`refs/heads/${defBranch}`);
            if (tip) {
                repo.refs.set(`refs/heads/${defBranch}`, tip);
                repo.upstream[defBranch] = {remote: 'origin', branch: defBranch};
                for (const [p, e] of repo.filesOf(tip)) {
                    checkoutFile(sh, repo, p, e);
                    repo.index.set(p, {hash: e.hash, mode: e.mode});
                }
                repo.reflog.unshift({id: tip, message: `clone: from ${srcAbs}`});
            } else if (!quiet) {
                ctx.err('warning: You appear to have cloned an empty repository.\n');
            }
            sh.repos.set(targetRoot, repo);
            if (!quiet) {
                ctx.err('done.\n');
            }
            return 0;
        },

        remote(ctx, args, repo) {
            const verbose = args.includes('-v') || args.includes('--verbose');
            const pos = args.filter((a) => !a.startsWith('-'));
            const sub = pos[0];
            if (!sub) {
                const names = Object.keys(repo.remotes).sort(compareBytes);
                for (const n of names) {
                    if (verbose) {
                        ctx.out(`${n}\t${repo.remotes[n]} (fetch)\n${n}\t${repo.remotes[n]} (push)\n`);
                    } else {
                        ctx.out(`${n}\n`);
                    }
                }
                return 0;
            }
            if (sub === 'add') {
                const [, name, url] = pos;
                if (!name || !url) {
                    throw fatal('usage: git remote add <name> <url>');
                }
                if (repo.remotes[name]) {
                    throw new GitError(`error: remote ${name} already exists.\n`, 3);
                }
                repo.remotes[name] = url;
                return 0;
            }
            if (sub === 'remove' || sub === 'rm') {
                const name = pos[1];
                if (!name || !repo.remotes[name]) {
                    throw new GitError(`error: No such remote: '${name || ''}'\n`, 2);
                }
                delete repo.remotes[name];
                const prefix = `refs/remotes/${name}/`;
                for (const r of [...repo.refs.keys()]) {
                    if (r.startsWith(prefix)) {
                        repo.refs.delete(r);
                    }
                }
                for (const [b, up] of Object.entries(repo.upstream)) {
                    if (up.remote === name) {
                        delete repo.upstream[b];
                    }
                }
                return 0;
            }
            if (sub === 'get-url') {
                const name = pos[1];
                if (!name || !repo.remotes[name]) {
                    throw fatal(`No such remote '${name || ''}'`);
                }
                ctx.out(`${repo.remotes[name]}\n`);
                return 0;
            }
            if (sub === 'set-url') {
                const [, name, url] = pos;
                if (!name || !url || !repo.remotes[name]) {
                    throw fatal(`No such remote '${name || ''}'`);
                }
                repo.remotes[name] = url;
                return 0;
            }
            throw fatal(`Unknown subcommand: ${sub}`);
        },

        fetch(ctx, args, repo) {
            const quiet = args.includes('-q') || args.includes('--quiet');
            const all = args.includes('--all');
            const pos = args.filter((a) => !a.startsWith('-'));
            if (all) {
                for (const name of Object.keys(repo.remotes).sort(compareBytes)) {
                    doFetch(ctx, repo, name, quiet);
                }
                return 0;
            }
            const b = repo.branch();
            const remoteName = pos[0] || repo.upstream[b]?.remote || 'origin';
            doFetch(ctx, repo, remoteName, quiet);
            return 0;
        },

        push(ctx, args, repo) {
            const sh = ctx.shell;
            const quiet = args.includes('-q') || args.includes('--quiet');
            const setUpstream = args.includes('-u') || args.includes('--set-upstream');
            const force = args.includes('-f') || args.includes('--force');
            const pos = args.filter((a) => !a.startsWith('-'));
            const cur = repo.branch();
            let remoteName = pos[0];
            let localBranch = pos[1];
            let remoteBranch = pos[1];
            if (!remoteName) {
                const up = cur && repo.upstream[cur];
                if (!up) {
                    throw new GitError(`fatal: The current branch ${cur || 'HEAD'} has no upstream branch.\n` +
                        'To push the current branch and set the remote as upstream, use\n\n' +
                        `    git push --set-upstream origin ${cur || 'main'}\n\n`);
                }
                remoteName = up.remote;
                localBranch = cur;
                remoteBranch = up.branch;
            } else if (!localBranch) {
                localBranch = cur;
                remoteBranch = repo.upstream[cur]?.branch || cur;
            } else if (localBranch.includes(':')) {
                [localBranch, remoteBranch] = localBranch.split(':');
            }
            const {url, target} = getRemote(sh, repo, remoteName);
            const localId = repo.refs.get(`refs/heads/${localBranch}`) || repo.resolve(localBranch);
            if (!localId) {
                throw new GitError(`error: src refspec ${localBranch} does not match any\n` +
                    `error: failed to push some refs to '${url}'\n`, 1);
            }
            const remoteRef = `refs/heads/${remoteBranch}`;
            const remoteId = target.refs.get(remoteRef) || null;
            if (remoteId === localId) {
                if (setUpstream && cur === localBranch) {
                    repo.upstream[localBranch] = {remote: remoteName, branch: remoteBranch};
                    if (!quiet) {
                        ctx.out(`branch '${localBranch}' set up to track '${remoteName}/${remoteBranch}'.\n`);
                    }
                }
                if (!quiet) {
                    ctx.err('Everything up-to-date\n');
                }
                return 0;
            }
            if (remoteId && !force && !repo.ancestors(localId).has(remoteId)) {
                ctx.err(`To ${url}\n` +
                    ` ! [rejected]        ${localBranch} -> ${remoteBranch} (fetch first)\n` +
                    `error: failed to push some refs to '${url}'\n` +
                    'hint: Updates were rejected because the remote contains work that you do not\n' +
                    'hint: have locally. This is usually caused by another repository pushing to\n' +
                    'hint: the same ref. If you want to integrate the remote changes, use\n' +
                    'hint: \'git pull\' before pushing again.\n' +
                    'hint: See the \'Note about fast-forwards\' in \'git push --help\' for details.\n');
                return 1;
            }
            const refused = sh.gitHooks && sh.gitHooks.refuse(target, remoteBranch, url, localBranch);
            if (refused) {
                ctx.err(refused);
                return 1;
            }
            copyObjects(repo, target);
            target.refs.set(remoteRef, localId);
            repo.refs.set(`refs/remotes/${remoteName}/${remoteBranch}`, localId);
            if (setUpstream) {
                repo.upstream[localBranch] = {remote: remoteName, branch: remoteBranch};
            }
            if (sh.gitHooks) {
                sh.gitHooks.pushed(sh, repo, target, remoteBranch, remoteId, localId, remoteName);
            }
            if (!quiet) {
                const line = !remoteId
                    ? ` * [new branch]      ${localBranch} -> ${remoteBranch}\n`
                    : `   ${repo.short(remoteId)}..${repo.short(localId)}  ${localBranch} -> ${remoteBranch}\n`;
                ctx.err(`To ${url}\n${line}`);
                if (setUpstream) {
                    ctx.out(`branch '${localBranch}' set up to track '${remoteName}/${remoteBranch}'.\n`);
                }
            }
            return 0;
        },

        pull(ctx, args, repo) {
            const quiet = args.includes('-q') || args.includes('--quiet');
            const ffOnly = args.includes('--ff-only');
            const noFf = args.includes('--no-ff');
            const pos = args.filter((a) => !a.startsWith('-'));
            const cur = repo.branch();
            const up = cur && repo.upstream[cur];
            const remoteName = pos[0] || up?.remote;
            const remoteBranch = pos[1] || up?.branch || cur;
            if (!remoteName) {
                throw fatal('There is no tracking information for the current branch.');
            }
            const {url} = doFetch(ctx, repo, remoteName, quiet);
            const trackingRef = `refs/remotes/${remoteName}/${remoteBranch}`;
            if (!repo.refs.has(trackingRef)) {
                throw fatal(`couldn't find remote ref ${remoteBranch}`);
            }
            const cleanUrl = url.replace(/\.git$/, '');
            const msg = `Merge branch '${remoteBranch}' of ${cleanUrl}`;
            const mergeArgs = [];
            if (quiet) {
                mergeArgs.push('-q');
            }
            if (ffOnly) {
                mergeArgs.push('--ff-only');
            }
            if (noFf) {
                mergeArgs.push('--no-ff');
            }
            mergeArgs.push('-m', msg, trackingRef);
            void setHead;
            return SUB.merge(ctx, mergeArgs, repo);
        },
    };
};
