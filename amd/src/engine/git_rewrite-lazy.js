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
 * Git history-rewriting and stash subcommands (phase 2, part C): rebase and stash.
 *
 * @module     filter_shelllab/engine/git_rewrite-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {compareBytes} from './vfs-lazy';

/**
 * Build rebase and stash subcommands using helpers from git_engine.
 *
 * @param {Object} H helpers
 * @returns {Object} subcommand name => implementation
 */
export const rewriteCommands = (H) => {
    const {GitError, fatal, compare, workFiles, blobContent, hashOfNode, modeOf, checkoutFile, removeFile, person,
        mergeTrees, applyMerge, moveTo, commitSummary, setHead, diffstat, changes, longStatus} = H;

    const resetWorktreeTo = (sh, repo, commitId) => {
        const files = repo.filesOf(commitId);
        const work = workFiles(sh, repo);
        for (const p of new Set([...repo.index.keys()])) {
            if (!files.has(p)) {
                removeFile(sh, repo, p);
            }
        }
        for (const [p, e] of files) {
            const node = work.get(p);
            if (!node || hashOfNode(node) !== e.hash || modeOf(node) !== e.mode) {
                checkoutFile(sh, repo, p, e);
            }
        }
        repo.index = new Map([...files].map(([p, e]) => [p, {hash: e.hash, mode: e.mode}]));
    };

    const runRebase = (ctx, repo, quiet) => {
        const sh = ctx.shell;
        const seq = repo.sequencer;
        while (seq.index < seq.total) {
            const id = seq.todo[seq.index];
            const c = repo.objects.get(id);
            const subject = c.message.split('\n')[0];
            if (!quiet) {
                ctx.err(`Rebasing (${seq.index + 1}/${seq.total})\r`);
            }
            const baseFiles = repo.filesOf(c.parents[0] || null);
            const ourFiles = repo.filesOf(repo.headCommit());
            const theirFiles = repo.filesOf(id);
            const labels = {ours: 'HEAD', theirs: `${repo.short(id)} (${subject})`};
            const {result, conflicts, log} = mergeTrees(repo, baseFiles, ourFiles, theirFiles, labels);
            applyMerge(sh, repo, ourFiles, result, conflicts);
            ctx.out(log);
            if (conflicts.length) {
                seq.current = id;
                seq.message = c.message;
                seq.author = c.author;
                ctx.err(`error: could not apply ${repo.short(id)}... ${subject}\n` +
                    'hint: Resolve all conflicts manually, mark them as resolved with\n' +
                    'hint: "git add/rm <conflicted_files>", then run "git rebase --continue".\n' +
                    'hint: You can instead skip this commit: run "git rebase --skip".\n' +
                    'hint: To abort and get back to the state before "git rebase", run "git rebase --abort".\n' +
                    `Could not apply ${repo.short(id)}... ${subject}\n`);
                return 1;
            }
            const tree = repo.writeTree(repo.index);
            const curHead = repo.headCommit();
            if (!curHead || tree !== repo.objects.get(curHead).tree) {
                const who = person(sh, repo);
                const newId = repo.put({type: 'commit', tree, parents: curHead ? [curHead] : [], author: c.author,
                    committer: who, message: c.message});
                repo.head = {detached: newId};
            }
            seq.index++;
        }
        const tip = repo.headCommit();
        if (seq.branchRef) {
            repo.refs.set(seq.branchRef, tip);
            repo.head = {ref: seq.branchRef};
        }
        repo.sequencer = null;
        if (tip) {
            repo.reflog.unshift({id: tip, message: `rebase (finish): returning to ${seq.branchRef || 'HEAD'}`});
        }
        if (!quiet) {
            ctx.err(`\r${' '.repeat(80)}\rSuccessfully rebased and updated ${seq.branchRef || 'HEAD'}.\n`);
        }
        return 0;
    };

    const parseStashIndex = (repo, arg) => {
        if (!arg) {
            return 0;
        }
        const m = /^(?:refs\/)?stash@\{(\d+)\}$/.exec(arg);
        if (!m) {
            throw fatal(`'${arg}' is not a stash-like commit`);
        }
        return Number(m[1]);
    };

    return {
        rebase(ctx, args, repo) {
            const sh = ctx.shell;
            const quiet = args.includes('-q') || args.includes('--quiet');
            const seq = repo.sequencer;
            if (args.includes('--abort')) {
                if (!seq || seq.op !== 'rebase') {
                    throw fatal('No rebase in progress?');
                }
                resetWorktreeTo(sh, repo, seq.origHead);
                repo.head = seq.branchRef ? {ref: seq.branchRef} : {detached: seq.origHead};
                repo.sequencer = null;
                return 0;
            }
            if (args.includes('--skip')) {
                if (!seq || seq.op !== 'rebase') {
                    throw fatal('No rebase in progress?');
                }
                resetWorktreeTo(sh, repo, repo.headCommit());
                seq.index++;
                return runRebase(ctx, repo, quiet);
            }
            if (args.includes('--continue')) {
                if (!seq || seq.op !== 'rebase') {
                    throw fatal('No rebase in progress?');
                }
                if ([...repo.index.values()].some((e) => e.conflict)) {
                    throw new GitError('error: Committing is not possible because you have unmerged files.\n' +
                        "hint: Fix them up in the work tree, and then use 'git add/rm <file>'\n" +
                        'hint: as appropriate to mark resolution and make a commit.\n' +
                        'fatal: Exiting because of an unresolved conflict.\n');
                }
                const curHead = repo.headCommit();
                const tree = repo.writeTree(repo.index);
                if (!curHead || tree !== repo.objects.get(curHead).tree) {
                    const who = person(sh, repo);
                    const newId = repo.put({type: 'commit', tree, parents: curHead ? [curHead] : [],
                        author: seq.author || who, committer: who, message: seq.message});
                    repo.head = {detached: newId};
                    if (!quiet) {
                        ctx.out(commitSummary(repo, newId));
                    }
                }
                seq.index++;
                return runRebase(ctx, repo, quiet);
            }
            if (seq) {
                throw fatal('It seems that there is already a rebase in progress.');
            }
            const pos = args.filter((a) => !a.startsWith('-'));
            const upstream = pos[0];
            if (!upstream) {
                throw fatal('Please specify which branch you want to rebase against.');
            }
            const onto = repo.resolve(upstream);
            if (!onto) {
                throw fatal(`invalid upstream '${upstream}'`);
            }
            const st = compare(sh, repo);
            if (st.unstaged.length) {
                throw new GitError('error: cannot rebase: You have unstaged changes.\n' +
                    'error: Please commit or stash them.\n', 128);
            }
            if (st.staged.length) {
                throw new GitError('error: cannot rebase: Your index contains uncommitted changes.\n' +
                    'error: Please commit or stash them.\n', 128);
            }
            const origHead = repo.headCommit();
            const branchRef = repo.head.ref || null;
            if (!origHead || origHead === onto || repo.ancestors(origHead).has(onto)) {
                if (!quiet) {
                    ctx.out(`Current branch ${repo.branch() || 'HEAD'} is up to date.\n`);
                }
                return 0;
            }
            if (repo.ancestors(onto).has(origHead)) {
                moveTo(sh, repo, onto, 'checkout');
                setHead(repo, onto, `rebase (finish): returning to ${branchRef || 'HEAD'}`);
                if (!quiet) {
                    ctx.err(`Successfully rebased and updated ${branchRef || 'HEAD'}.\n`);
                }
                return 0;
            }
            const ontoAnc = repo.ancestors(onto);
            const todo = [];
            let cur = origHead;
            while (cur && !ontoAnc.has(cur)) {
                todo.push(cur);
                cur = repo.objects.get(cur).parents[0] || null;
            }
            todo.reverse();
            moveTo(sh, repo, onto, 'checkout');
            repo.head = {detached: onto};
            repo.sequencer = {op: 'rebase', rebase: true, branchRef, origHead, onto, todo, index: 0, total: todo.length};
            return runRebase(ctx, repo, quiet);
        },

        stash(ctx, args, repo) {
            const sh = ctx.shell;
            const first = args[0];
            const sub = first && !first.startsWith('-') ? first : 'push';
            const rest = first && !first.startsWith('-') ? args.slice(1) : args.slice();
            if (sub === 'list') {
                const lines = repo.stash.map((id, i) => `stash@{${i}}: ${repo.objects.get(id).message.split('\n')[0]}\n`);
                ctx.out(lines.join(''));
                return 0;
            }
            if (sub === 'clear') {
                repo.stash = [];
                return 0;
            }
            if (sub === 'drop') {
                const arg = rest.find((a) => !a.startsWith('-'));
                const n = parseStashIndex(repo, arg);
                if (n < 0 || n >= repo.stash.length) {
                    throw fatal(`log for 'stash' only has ${repo.stash.length} entries`);
                }
                const [id] = repo.stash.splice(n, 1);
                ctx.out(`Dropped ${arg || `refs/stash@{${n}}`} (${id})\n`);
                return 0;
            }
            if (sub === 'show') {
                const arg = rest.find((a) => !a.startsWith('-'));
                const n = parseStashIndex(repo, arg);
                if (n < 0 || n >= repo.stash.length) {
                    throw fatal('No stash entries found.');
                }
                const id = repo.stash[n];
                const c = repo.objects.get(id);
                const list = changes(repo, repo.filesOf(c.parents[0]), repo.filesOf(id));
                ctx.out(diffstat(list, false));
                return 0;
            }
            if (sub === 'apply' || sub === 'pop') {
                const arg = rest.find((a) => !a.startsWith('-'));
                const n = parseStashIndex(repo, arg);
                if (n < 0 || n >= repo.stash.length) {
                    throw fatal('No stash entries found.');
                }
                const id = repo.stash[n];
                const c = repo.objects.get(id);
                const baseFiles = repo.filesOf(c.parents[0]);
                const theirFiles = repo.filesOf(id);
                const work = workFiles(sh, repo);
                const ourFiles = new Map();
                for (const p of repo.index.keys()) {
                    const node = work.get(p);
                    if (node) {
                        ourFiles.set(p, {hash: repo.put({type: 'blob', content: blobContent(node)}), mode: modeOf(node)});
                    }
                }
                const {result, conflicts, log} = mergeTrees(repo, baseFiles, ourFiles, theirFiles,
                    {ours: 'Updated upstream', theirs: 'Stashed changes'});
                if (log) {
                    ctx.out(log);
                }
                for (const p of new Set([...ourFiles.keys(), ...result.keys()])) {
                    const now = result.get(p);
                    const before = ourFiles.get(p);
                    if (now && (!before || before.hash !== now.hash || before.mode !== now.mode)) {
                        checkoutFile(sh, repo, p, now);
                    } else if (!now) {
                        removeFile(sh, repo, p);
                    }
                }
                for (const cf of conflicts) {
                    const hash = repo.put({type: 'blob', content: cf.content});
                    checkoutFile(sh, repo, cf.path, {hash, mode: cf.mode});
                    repo.index.set(cf.path, {conflict: {kind: cf.kind, base: cf.b, ours: cf.o, theirs: cf.t}});
                }
                if (c.parents.length >= 3) {
                    const untrFiles = repo.filesOf(c.parents[2]);
                    for (const [p, e] of untrFiles) {
                        checkoutFile(sh, repo, p, e);
                    }
                }
                ctx.out(longStatus(sh, repo).text);
                if (conflicts.length) {
                    return 1;
                }
                if (sub === 'pop') {
                    repo.stash.splice(n, 1);
                    ctx.out(`Dropped ${arg || `refs/stash@{${n}}`} (${id})\n`);
                }
                return 0;
            }
            if (sub === 'push' || sub === 'save') {
                const includeUntracked = rest.includes('-u') || rest.includes('--include-untracked');
                let customMsg = null;
                for (let i = 0; i < rest.length; i++) {
                    if (rest[i] === '-m' || rest[i] === '--message') {
                        customMsg = rest[++i] ?? '';
                    } else if (rest[i].startsWith('-m') && rest[i].length > 2) {
                        customMsg = rest[i].slice(2);
                    } else if (sub === 'save' && !rest[i].startsWith('-')) {
                        customMsg = rest.slice(i).join(' ');
                        break;
                    }
                }
                const head = repo.headCommit();
                if (!head) {
                    throw fatal('You do not have the initial commit yet');
                }
                const st = compare(sh, repo);
                const work = workFiles(sh, repo);
                const untrackedPaths = [...work.keys()].filter((p) => !repo.index.has(p)).sort(compareBytes);
                if (!st.staged.length && !st.unstaged.length && (!includeUntracked || !untrackedPaths.length)) {
                    ctx.out('No local changes to save\n');
                    return 0;
                }
                const headObj = repo.objects.get(head);
                const branch = repo.branch() || '(no branch)';
                const headSubj = headObj.message.split('\n')[0];
                const who = person(sh, repo);
                const idxTree = repo.writeTree(repo.index);
                const idxId = repo.put({type: 'commit', tree: idxTree, parents: [head], author: who, committer: who,
                    message: `index on ${branch}: ${repo.short(head)} ${headSubj}\n`});
                const parents = [head, idxId];
                if (includeUntracked) {
                    const untrMap = new Map();
                    for (const p of untrackedPaths) {
                        const node = work.get(p);
                        untrMap.set(p, {hash: repo.put({type: 'blob', content: blobContent(node)}), mode: modeOf(node)});
                    }
                    const untrTree = repo.writeTree(untrMap);
                    const untrId = repo.put({type: 'commit', tree: untrTree, parents: [], author: who, committer: who,
                        message: `untracked files on ${branch}: ${repo.short(head)} ${headSubj}\n`});
                    parents.push(untrId);
                }
                const wipMap = new Map();
                for (const p of repo.index.keys()) {
                    const node = work.get(p);
                    if (node) {
                        wipMap.set(p, {hash: repo.put({type: 'blob', content: blobContent(node)}), mode: modeOf(node)});
                    }
                }
                const wipTree = repo.writeTree(wipMap);
                const defaultLabel = `WIP on ${branch}: ${repo.short(head)} ${headSubj}`;
                const label = customMsg !== null ? `On ${branch}: ${customMsg}` : defaultLabel;
                const wipId = repo.put({type: 'commit', tree: wipTree, parents, author: who, committer: who,
                    message: label});
                repo.stash.unshift(wipId);
                resetWorktreeTo(sh, repo, head);
                if (includeUntracked) {
                    for (const p of untrackedPaths) {
                        removeFile(sh, repo, p);
                    }
                }
                ctx.out(`Saved working directory and index state ${label}\n`);
                return 0;
            }
            throw fatal(`unknown subcommand: ${sub}`);
        },
    };
};
