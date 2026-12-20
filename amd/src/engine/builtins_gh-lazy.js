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
 * The gh command (a subset of the GitHub CLI) over the simulated GitHub of github.js: auth status, issue
 * create/list/view/close/reopen/comment, pr create/list/view/merge/review/comment/close/checks, run list/view.
 *
 * @module     filter_shelllab/engine/builtins_gh-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, max-len, no-nested-ternary, camelcase */

import {getopt} from './common-lazy';
import {findRepo} from './git_engine-lazy';
import {
    remoteOf, defaultBranch, addIssue, addPull, commitsBetween, mergeBlocker, mergePull, triggerWorkflows, closeByText,
    dispatchable, dispatchWorkflow, workflowFiles, HUB_LIMITS,
} from './github-lazy';

class GhError extends Error {
    /**
     * @param {string} text
     * @param {number} [code=1]
     */
    constructor(text, code = 1) {
        super(text);
        this.code = code;
    }
}

const USAGE = 'Work seamlessly with GitHub from the command line.\n\nUSAGE\n  gh <command> <subcommand> [flags]\n\n' +
    'CORE COMMANDS\n  issue:      Manage issues\n  pr:         Manage pull requests\n  run:        View details about workflow runs\n  workflow:   View details about GitHub Actions workflows\n  api:        Make an authenticated GitHub API request\n\n' +
    'GENERAL COMMANDS\n  auth:       Authenticate gh and git with GitHub\n';

/**
 * "about 3 minutes ago".
 *
 * @param {number} now clock
 * @param {number} then
 * @returns {string}
 */
const ago = (now, then) => {
    const s = Math.max(0, now - then);
    const unit = (n, name) => `about ${n} ${name}${n === 1 ? '' : 's'} ago`;
    if (s < 60) {
        return 'less than a minute ago';
    }
    if (s < 3600) {
        return unit(Math.floor(s / 60), 'minute');
    }
    if (s < 86400) {
        return unit(Math.floor(s / 3600), 'hour');
    }
    return unit(Math.floor(s / 86400), 'day');
};

const iso = (t) => new Date(t * 1000).toISOString().replace('.000Z', 'Z');

/**
 * Align columns with two spaces between them (the tty tables of gh).
 *
 * @param {string[]} head
 * @param {string[][]} rows
 * @returns {string}
 */
const table = (head, rows) => {
    const all = [head, ...rows];
    const widths = head.map((h, i) => Math.max(...all.map((r) => String(r[i]).length)));
    return all.map((r) => r.map((c, i) => (i === r.length - 1 ? String(c) : String(c).padEnd(widths[i] + 2))).join('')).join('\n') + '\n';
};

const mark = (conclusion) => (conclusion === 'success' ? '✓' : (conclusion === 'failure' ? 'X' : '-'));

/**
 * Value of a flag given with its short or long name.
 *
 * @param {Object} o result of getopt
 * @param {string} key
 * @returns {string|undefined}
 */
const val = (o, key) => (o.values[key] ? o.values[key][o.values[key].length - 1] : undefined);

const SPEC = {
    flags: 'fdw',
    withValue: 'tbBHlLsAqR',
    'long': {
        '--title': 't', '--body': 'b', '--base': 'B', '--head': 'H', '--label': 'l', '--limit': 'L', '--state': 's',
        '--author': 'A', '--fill': 'f', '--draft': 'd', '--repo': 'R', '--web': 'w', '--search': 'q',
    },
};
const MERGE_SPEC = {
    flags: 'msrd',
    withValue: 'bAR',
    'long': {'--merge': 'm', '--squash': 's', '--rebase': 'r', '--delete-branch': 'd', '--body': 'b', '--admin': 'A', '--repo': 'R'},
};
const REVIEW_SPEC = {
    flags: 'arc',
    withValue: 'bR',
    'long': {'--approve': 'a', '--request-changes': 'r', '--comment': 'c', '--body': 'b', '--repo': 'R'},
};
const RUN_SPEC = {
    flags: 'e',
    withValue: 'LR',
    'long': {'--limit': 'L', '--log': 'g', '--log-failed': 'F', '--exit-status': 'e', '--repo': 'R', '--workflow': 'w'},
    // Note: gh run view --log has no short form; the keys g and F are flags.
};

/**
 * The option table of a subcommand (short flags mean different things in different subcommands).
 *
 * @param {string} group
 * @param {string} sub
 * @returns {Object}
 */
const WORKFLOW_SPEC = {
    flags: '',
    withValue: 'fFrR',
    'long': {'--raw-field': 'f', '--field': 'F', '--ref': 'r', '--repo': 'R'},
};
const API_SPEC = {
    flags: 'i',
    withValue: 'XqfFHR',
    'long': {'--method': 'X', '--jq': 'q', '--raw-field': 'f', '--field': 'F', '--header': 'H', '--include': 'i'},
};

const specFor = (group, sub) => {
    if (group === 'workflow') {
        return WORKFLOW_SPEC;
    }
    if (group === 'api') {
        return API_SPEC;
    }
    if (group === 'pr' && sub === 'merge') {
        return MERGE_SPEC;
    }
    if (group === 'pr' && sub === 'review') {
        return REVIEW_SPEC;
    }
    if (group === 'run') {
        return Object.assign({}, RUN_SPEC, {flags: 'egF'});
    }
    return SPEC;
};

const gh = (ctx, work, o, group, sub, args) => {
    const sh = ctx.shell;
    const remote = remoteOf(sh, work);
    if (!remote) {
        throw new GhError('none of the git remotes configured for this repository correspond to the GitHub.com host.\n');
    }
    const {hub, target} = remote;
    const tty = sh.tty && ctx.fds[1].kind === 'term';
    const now = sh.clock;
    const out = (t) => ctx.out(t);
    const err = (t) => ctx.err(t);
    const bodyOf = () => val(o, 'b') ?? '';
    const number = (a) => {
        const n = parseInt(String(a).replace(/^#/, ''), 10);
        return Number.isNaN(n) ? null : n;
    };
    const find = (list, a) => {
        const n = number(a);
        const item = n === null ? null : list.find((x) => x.number === n);
        if (!item) {
            throw new GhError(`GraphQL: Could not resolve to ${list === hub.issues ? 'an issue' : 'a pull request'} with the number of ${a}. ` +
                `(repository.${list === hub.issues ? 'issue' : 'pullRequest'})\n`);
        }
        return item;
    };

    if (group === 'issue') {
        if (sub === 'create') {
            const title = val(o, 't');
            if (title === undefined) {
                throw new GhError('must provide `--title` and `--body` (or `--fill`) when not running interactively\n');
            }
            const issue = addIssue(hub, {title, body: bodyOf(), author: sh.user, labels: o.values.l || [], time: now});
            if (tty) {
                err(`\nCreating issue in ${remote.slug}\n\n`);
            }
            out(`${remote.url}/issues/${issue.number}\n`);
            return 0;
        }
        if (sub === 'list') {
            const state = val(o, 's') || 'open';
            const label = val(o, 'l');
            const author = val(o, 'A');
            const limit = parseInt(val(o, 'L') || '30', 10);
            const all = hub.issues.filter((i) => (state === 'all' || i.state === state) && (!label || i.labels.includes(label)) &&
                (!author || i.author === author)).reverse();
            const shown = all.slice(0, limit);
            if (!all.length) {
                if (tty) {
                    err(`\nNo ${state === 'all' ? '' : `${state} `}issues match your search in ${remote.slug}\n\n`);
                }
                return 0;
            }
            if (tty) {
                out(`\nShowing ${shown.length} of ${all.length} ${state === 'all' ? '' : `${state} `}issue${all.length === 1 ? '' : 's'} in ` +
                    `${remote.slug}\n\n`);
                out(table(['ID', 'TITLE', 'LABELS', 'UPDATED'], shown.map((i) => [`#${i.number}`, i.title, i.labels.join(', '),
                    ago(now, i.time)])));
            } else {
                out(shown.map((i) => `${i.number}\t${i.state.toUpperCase()}\t${i.title}\t${i.labels.join(', ')}\t${iso(i.time)}\n`).join(''));
            }
            return 0;
        }
        if (['view', 'close', 'reopen', 'comment'].includes(sub)) {
            if (!args.length) {
                throw new GhError('accepts 1 arg(s), received 0\n');
            }
            const issue = find(hub.issues, args[0]);
            if (sub === 'view') {
                if (tty) {
                    out(`${issue.title} #${issue.number}\n${issue.state === 'open' ? 'Open' : 'Closed'} • ${issue.author} opened ` +
                        `${ago(now, issue.time)} • ${issue.comments.length} comment${issue.comments.length === 1 ? '' : 's'}\n\n` +
                        `${issue.body ? `  ${issue.body.split('\n').join('\n  ')}\n\n` : ''}` +
                        `View this issue on GitHub: ${remote.url}/issues/${issue.number}\n`);
                } else {
                    out(`title:\t${issue.title}\nstate:\t${issue.state.toUpperCase()}\nauthor:\t${issue.author}\nlabels:\t${issue.labels.join(', ')}\n` +
                        `comments:\t${issue.comments.length}\nnumber:\t${issue.number}\n--\n${issue.body}\n`);
                }
            } else if (sub === 'close') {
                if (issue.state === 'closed') {
                    err(`! Issue #${issue.number} (${issue.title}) is already closed\n`);
                } else {
                    issue.state = 'closed';
                    issue.closedBy = 'manual';
                    err(`✓ Closed issue #${issue.number} (${issue.title})\n`);
                }
            } else if (sub === 'reopen') {
                if (issue.state === 'open') {
                    err(`! Issue #${issue.number} (${issue.title}) is already open\n`);
                } else {
                    issue.state = 'open';
                    issue.closedBy = null;
                    err(`✓ Reopened issue #${issue.number} (${issue.title})\n`);
                }
            } else {
                if (val(o, 'b') === undefined) {
                    throw new GhError('flag needs an argument: --body\n');
                }
                issue.comments.push({author: sh.user, body: String(val(o, 'b')).slice(0, HUB_LIMITS.text), time: now});
                out(`${remote.url}/issues/${issue.number}#issuecomment-${issue.comments.length}\n`);
            }
            return 0;
        }
    }

    if (group === 'pr') {
        const branch = work.branch();
        const current = () => hub.prs.find((p) => p.state === 'open' && p.head === branch);
        const target1 = (a) => {
            if (a === undefined) {
                const p = current();
                if (!p) {
                    throw new GhError(`no pull requests found for branch "${branch}"\n`);
                }
                return p;
            }
            const byBranch = hub.prs.filter((p) => p.head === a).pop();
            return /^#?\d+$/.test(a) ? find(hub.prs, a) : (byBranch || find(hub.prs, a));
        };
        if (sub === 'create') {
            const base = val(o, 'B') || defaultBranch(target);
            const head = val(o, 'H') || branch;
            if (!head) {
                throw new GhError('aborted: you are not currently on a branch; use --head\n');
            }
            if (head === base) {
                throw new GhError(`head branch "${head}" is the same as base branch "${base}", cannot create a pull request\n`);
            }
            const headId = target.refs.get(`refs/heads/${head}`);
            const baseId = target.refs.get(`refs/heads/${base}`);
            if (!headId) {
                throw new GhError('aborted: you must first push the current branch to a remote, or use the --head flag\n');
            }
            if (!baseId) {
                throw new GhError(`GraphQL: Could not resolve to a Ref with the name '${base}'. (createPullRequest)\n`);
            }
            const commits = commitsBetween(target, baseId, headId);
            if (!commits.length) {
                throw new GhError(`pull request create failed: GraphQL: No commits between ${base} and ${head} (createPullRequest)\n`);
            }
            const dup = hub.prs.find((p) => p.state === 'open' && p.head === head && p.base === base);
            if (dup) {
                throw new GhError(`a pull request for branch "${head}" into branch "${base}" already exists:\n${remote.url}/pull/${dup.number}\n`);
            }
            let title = val(o, 't');
            let body = val(o, 'b');
            if (o.opts.f) {
                const first = target.objects.get(commits[commits.length - 1]);
                const lines = first.message.split('\n');
                title = title ?? lines[0];
                body = body ?? lines.slice(1).join('\n').trim();
            }
            if (title === undefined || (body === undefined && !o.opts.f)) {
                throw new GhError('must provide `--title` and `--body` (or `--fill` or `fill-first` or `--fillverbose`) when not running interactively\n');
            }
            const pr = addPull(hub, {title, body, head, base, author: sh.user, time: now});
            if (tty) {
                err(`\nCreating pull request for ${head} into ${base} in ${remote.slug}\n\n`);
            }
            triggerWorkflows(sh, remote, 'pull_request', base, headId, title);
            out(`${remote.url}/pull/${pr.number}\n`);
            return 0;
        }
        if (sub === 'list') {
            const state = val(o, 's') || 'open';
            const limit = parseInt(val(o, 'L') || '30', 10);
            const want = (p) => state === 'all' || (state === 'closed' ? p.state !== 'open' : p.state === state);
            const all = hub.prs.filter((p) => want(p) && (!val(o, 'H') || p.head === val(o, 'H')) &&
                (!val(o, 'B') || p.base === val(o, 'B')) && (!val(o, 'A') || p.author === val(o, 'A'))).reverse();
            const shown = all.slice(0, limit);
            if (!all.length) {
                if (tty) {
                    err(`\nNo ${state === 'all' ? '' : `${state} `}pull requests match your search in ${remote.slug}\n\n`);
                }
                return 0;
            }
            if (tty) {
                out(`\nShowing ${shown.length} of ${all.length} ${state === 'all' ? '' : `${state} `}pull request` +
                    `${all.length === 1 ? '' : 's'} in ${remote.slug}\n\n`);
                out(table(['ID', 'TITLE', 'BRANCH', 'CREATED AT'], shown.map((p) => [`#${p.number}`, p.title, p.head, ago(now, p.time)])));
            } else {
                out(shown.map((p) => `${p.number}\t${p.title}\t${p.head}\t${p.state === 'open' ? 'OPEN' : p.state.toUpperCase()}\t${iso(p.time)}\n`).join(''));
            }
            return 0;
        }
        if (sub === 'checkout') {
            const pr = target1(args[0]);
            const cmd = `git fetch origin ${pr.head} && (git checkout ${pr.head} 2>/dev/null || git checkout -b ${pr.head} origin/${pr.head})`;
            const res = sh.runText(cmd, '', {'0': null, '1': {kind: 'pipe', buf: ''}, '2': {kind: 'pipe', buf: ''}}, true);
            out(res.out);
            err(res.err || '');
            return res.status;
        }
        if (['view', 'merge', 'review', 'comment', 'close', 'checks', 'diff'].includes(sub)) {
            const pr = target1(args[0]);
            const label = `${pr.state === 'merged' ? 'Merged' : (pr.state === 'open' ? 'Open' : 'Closed')}`;
            if (sub === 'view') {
                const n = pr.state === 'merged' ? 0 : 0;
                void n;
                const headId = target.refs.get(`refs/heads/${pr.head}`);
                const baseId = target.refs.get(`refs/heads/${pr.base}`);
                const count = headId && baseId ? commitsBetween(target, baseId, headId).length : 0;
                if (tty) {
                    out(`${pr.title} #${pr.number}\n${label} • ${pr.author} wants to merge ${count} commit${count === 1 ? '' : 's'} into ` +
                        `${pr.base} from ${pr.head} • ${ago(now, pr.time)}\n\n${pr.body ? `  ${pr.body.split('\n').join('\n  ')}\n\n` : ''}` +
                        `View this pull request on GitHub: ${remote.url}/pull/${pr.number}\n`);
                } else {
                    out(`title:\t${pr.title}\nstate:\t${pr.state.toUpperCase()}\nauthor:\t${pr.author}\nlabels:\t${pr.labels.join(', ')}\n` +
                        `reviewers:\t\nnumber:\t${pr.number}\nurl:\t${remote.url}/pull/${pr.number}\n--\n${pr.body}\n`);
                }
                return 0;
            }
            if (sub === 'diff') {
                const text = sh.runText(`git -C ${JSON.stringify(target.root)} diff ${pr.base}...${pr.head}`, '',
                    {'0': null, '1': {kind: 'pipe', buf: ''}, '2': {kind: 'pipe', buf: ''}}, true);
                out(text.out);
                return text.status;
            }
            if (sub === 'checks') {
                const headId = target.refs.get(`refs/heads/${pr.head}`);
                const runs = hub.runs.filter((r) => r.sha === headId && r.event === 'pull_request');
                if (!runs.length) {
                    throw new GhError(`no checks reported on the '${pr.head}' branch\n`);
                }
                out(runs.map((r) => `${r.workflow}\t${r.conclusion === 'success' ? 'pass' : 'fail'}\t0\t${remote.url}/actions/runs/${r.id}\n`).join(''));
                return runs.some((r) => r.conclusion !== 'success') ? 1 : 0;
            }
            if (sub === 'comment') {
                if (val(o, 'b') === undefined) {
                    throw new GhError('flag needs an argument: --body\n');
                }
                pr.comments.push({author: sh.user, body: String(val(o, 'b')).slice(0, HUB_LIMITS.text), time: now});
                out(`${remote.url}/pull/${pr.number}#issuecomment-${pr.comments.length}\n`);
                return 0;
            }
            if (sub === 'close') {
                if (pr.state !== 'open') {
                    err(`! Pull request #${pr.number} (${pr.title}) can't be closed because it was already ${pr.state}\n`);
                    return 1;
                }
                pr.state = 'closed';
                err(`✓ Closed pull request #${pr.number} (${pr.title})\n`);
                return 0;
            }
            if (sub === 'review') {
                const state = o.opts.a ? 'APPROVED' : (o.opts.r ? 'CHANGES_REQUESTED' : 'COMMENTED');
                if (!o.opts.a && !o.opts.r && !o.opts.c) {
                    throw new GhError('--approve, --request-changes, or --comment required when not running interactively\n');
                }
                if (state !== 'COMMENTED' && pr.author === sh.user) {
                    throw new GhError(`failed to create review: GraphQL: Review Can not ${o.opts.a ? 'approve' : 'request changes on'} your own pull request (addPullRequestReview)\n`);
                }
                if (pr.state !== 'open') {
                    throw new GhError(`failed to create review: GraphQL: Pull request is ${pr.state}\n`);
                }
                pr.reviews.push({author: sh.user, state, body: String(val(o, 'b') ?? '').slice(0, HUB_LIMITS.text), time: now});
                err(`✓ ${state === 'APPROVED' ? 'Approved' : (state === 'CHANGES_REQUESTED' ? 'Requested changes to' : 'Reviewed')} ` +
                    `pull request #${pr.number}${state === 'COMMENTED' ? '' : ` (${pr.title})`}\n`);
                return 0;
            }
            // Merge the pull request.
            if (pr.state === 'merged') {
                err(`! Pull request #${pr.number} (${pr.title}) was already merged\n`);
                return 1;
            }
            if (pr.state === 'closed') {
                err(`X Pull request #${pr.number} (${pr.title}) can't be merged because it was closed\n`);
                return 1;
            }
            const method = o.opts.s ? 'squash' : (o.opts.r ? 'rebase' : 'merge');
            const why = mergeBlocker(remote, pr);
            if (why) {
                err(`X Pull request #${pr.number} is not mergeable: ${why}\n`);
                return 1;
            }
            mergePull(sh, remote, pr, method, !!o.opts.d);
            const word = {merge: 'Merged', squash: 'Squashed and merged', rebase: 'Rebased and merged'}[method];
            err(`✓ ${word} pull request #${pr.number} (${pr.title})\n`);
            if (o.opts.d) {
                err(`✓ Deleted branch ${pr.head}\n`);
            }
            return 0;
        }
    }

    if (group === 'run') {
        const runs = hub.runs;
        if (sub === 'list') {
            const limit = parseInt(val(o, 'L') || '20', 10);
            const shown = runs.slice().reverse().slice(0, limit);
            if (!shown.length) {
                if (tty) {
                    err('\nNo runs found\n');
                }
                return 0;
            }
            if (tty) {
                out(table(['STATUS', 'TITLE', 'WORKFLOW', 'BRANCH', 'EVENT', 'ID', 'AGE'], shown.map((r) => [mark(r.conclusion),
                    r.title, r.workflow, r.branch, r.event, r.id, ago(now, r.time)])));
            } else {
                out(shown.map((r) => `completed\t${r.conclusion}\t${r.title}\t${r.workflow}\t${r.branch}\t${r.event}\t${r.id}\t0s\t${iso(r.time)}\n`).join(''));
            }
            return 0;
        }
        if (sub === 'view') {
            const n = args.length ? number(args[0]) : (runs.length ? runs[runs.length - 1].id : null);
            const run = runs.find((r) => r.id === n);
            if (!run) {
                throw new GhError(`HTTP 404: Not Found (https://api.github.com/repos/${remote.slug}/actions/runs/${args[0] ?? ''})\n`);
            }
            if (o.opts.g || o.opts.F) {
                for (const job of run.jobs) {
                    for (const step of job.steps) {
                        if (o.opts.F && step.conclusion !== 'failure') {
                            continue;
                        }
                        for (const line of step.log.split('\n').filter((l, i, a) => i < a.length - 1 || l !== '')) {
                            out(`${job.name}\t${step.name}\t${line}\n`);
                        }
                    }
                }
                return 0;
            }
            let text = `\n${mark(run.conclusion)} ${run.branch} ${run.workflow} · ${run.id}\nTriggered via ${run.event} ${ago(now, run.time)}\n\n`;
            if (run.error) {
                text += `X ${run.error}\n`;
            }
            text += 'JOBS\n';
            for (const job of run.jobs) {
                text += `${mark(job.conclusion)} ${job.name}\n`;
                for (const step of job.steps) {
                    text += `  ${mark(step.conclusion)} ${step.name}\n`;
                }
            }
            text += `\nView this run on GitHub: ${remote.url}/actions/runs/${run.id}\n`;
            out(text);
            return o.opts.e && run.conclusion !== 'success' ? 1 : 0;
        }
    }
    if (group === 'workflow') {
        return ghWorkflow(ctx, remote, o, sub, args, tty);
    }
    void closeByText;
    throw new GhError(`unknown command "${sub ?? ''}" for "gh ${group}"\n`, 1);
};

/**
 * The gh workflow subcommands: list and run.
 *
 * @param {Object} ctx
 * @param {Object} remote
 * @param {Object} o
 * @param {string} sub
 * @param {string[]} args
 * @param {boolean} tty
 * @returns {number}
 */
const ghWorkflow = (ctx, remote, o, sub, args, tty) => {
    const {target} = remote;
    const sh = ctx.shell;
    const branch = defaultBranch(target);
    const all = [];
    const tip = target.refs.get(`refs/heads/${branch}`);
    for (const wf of tip ? workflowFiles(target, tip) : []) {
        const m = /^name:\s*(.+)$/m.exec(wf.text);
        all.push({path: wf.path, file: wf.path.split('/').pop(), name: m ? m[1].replace(/^['"]|['"]$/g, '').trim() : wf.path.split('/').pop()});
    }
    if (sub === 'list') {
        if (!all.length) {
            if (tty) {
                ctx.err('\nNo workflows found\n');
            }
            return 0;
        }
        ctx.out(all.map((w, i) => (tty ? `${w.name}  active  ${1000 + i}\n` : `${w.name}\tactive\t${1000 + i}\n`)).join(''));
        return 0;
    }
    if (sub === 'run') {
        if (!args.length) {
            throw new GhError('could not determine workflow: no workflow given\n');
        }
        const want = String(args[0]);
        const wf = all.find((w) => w.file === want || w.name === want || w.path === want);
        if (!wf) {
            throw new GhError(`could not find any workflows named ${want}\n`);
        }
        const ref = val(o, 'r') || branch;
        const found = dispatchable(remote, ref).find((d) => d.path === wf.path);
        if (!found) {
            throw new GhError(`failed to run workflow: HTTP 422: Workflow does not have 'workflow_dispatch' trigger (https://api.github.com/repos/${remote.slug}/actions/workflows/${wf.file}/dispatches)\n`);
        }
        const given = {};
        for (const kv of [...(o.values.f || []), ...(o.values.F || [])]) {
            const at = String(kv).indexOf('=');
            if (at < 1) {
                throw new GhError(`could not parse field: ${kv}\n`);
            }
            given[kv.slice(0, at)] = kv.slice(at + 1);
        }
        try {
            dispatchWorkflow(sh, remote, found, ref, given);
        } catch (e) {
            throw new GhError(`failed to run workflow: HTTP 422: ${e.message}\n`);
        }
        ctx.out(`\u2713 Created workflow_dispatch event for ${wf.file} at ${ref}\n\nTo see runs for this workflow, try: gh run list --workflow=${wf.file}\n`);
        return 0;
    }
    throw new GhError(`unknown command "${sub ?? ''}" for "gh workflow"\n`);
};

/**
 * The gh api command: read-only GET of the endpoints that the simulated GitHub knows.
 *
 * @param {Object} ctx
 * @param {Object} remote
 * @param {Object} o
 * @param {string} path
 * @returns {number}
 */
const ghApi = (ctx, remote, o, path) => {
    const {hub} = remote;
    const method = String(val(o, 'X') || 'GET').toUpperCase();
    if (method !== 'GET') {
        throw new GhError('gh api: only GET requests are available in ShellLab\n');
    }
    const clean = String(path || '').replace(/^\//, '').replace('{owner}', remote.owner).replace('{repo}', remote.name)
        .replace(`repos/${remote.slug}`, 'repos');
    const url = (kind, n) => `https://github.com/${remote.slug}/${kind}/${n}`;
    const issue = (i) => ({number: i.number, title: i.title, state: i.state, body: i.body, user: {login: i.author},
        labels: i.labels.map((name) => ({name})), comments: i.comments.length, html_url: url('issues', i.number)});
    const pull = (p) => ({number: p.number, title: p.title, state: p.state === 'open' ? 'open' : 'closed', merged: p.state === 'merged',
        body: p.body, user: {login: p.author}, head: {ref: p.head}, base: {ref: p.base}, html_url: url('pull', p.number)});
    const run = (r) => ({id: r.id, name: r.workflow, event: r.event, head_branch: r.branch, head_sha: r.sha,
        status: r.status, conclusion: r.conclusion, html_url: url('actions/runs', r.id)});
    let data = null;
    let m;
    if (clean === 'user') {
        data = {login: ctx.shell.user};
    } else if (clean === 'repos') {
        data = {full_name: remote.slug, name: remote.name, owner: {login: remote.owner}, default_branch: defaultBranch(remote.target),
            html_url: remote.url};
    } else if (clean === 'repos/issues') {
        data = hub.issues.map(issue);
    } else if (clean === 'repos/pulls') {
        data = hub.prs.map(pull);
    } else if (clean === 'repos/actions/runs') {
        data = {total_count: hub.runs.length, workflow_runs: hub.runs.slice().reverse().map(run)};
    } else if ((m = /^repos\/(issues|pulls|actions\/runs)\/(\d+)$/.exec(clean))) {
        const n = parseInt(m[2], 10);
        const item = m[1] === 'issues' ? hub.issues.find((x) => x.number === n) : (m[1] === 'pulls' ?
            hub.prs.find((x) => x.number === n) : hub.runs.find((x) => x.id === n));
        data = item ? {issues: issue, pulls: pull, 'actions/runs': run}[m[1]](item) : null;
    }
    if (data === null) {
        throw new GhError(`gh: Not Found (HTTP 404)\n`);
    }
    const q = val(o, 'q');
    if (q) {
        const parts = q.replace(/^\./, '').split('.').filter(Boolean);
        let cur = data;
        for (const part of parts) {
            const [key, idx] = /^(\w*)\[(\d*)\]$/.test(part) ? /^(\w*)\[(\d*)\]$/.exec(part).slice(1) : [part, null];
            cur = key ? (cur === null || cur === undefined ? undefined : cur[key]) : cur;
            if (idx !== null && Array.isArray(cur)) {
                cur = idx === '' ? cur : cur[Number(idx)];
            }
        }
        ctx.out(typeof cur === 'object' && cur !== null ? JSON.stringify(cur, null, 2) + '\n' : `${cur ?? ''}\n`);
        return 0;
    }
    ctx.out(JSON.stringify(data, null, 2) + '\n');
    return 0;
};

/**
 * The gh command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const ghCommand = (ctx) => {
    const peek = ctx.args.filter((a) => !a.startsWith('-'));
    const o = getopt(ctx.args, specFor(peek[0], peek[1]));
    const [group, sub, ...rest] = o.operands;
    if (ctx.args.includes('--version')) {
        ctx.out('gh version 2.62.0 (ShellLab)\nhttps://github.com/cli/cli/releases/tag/v2.62.0\n');
        return 0;
    }
    if (!group || group === 'help') {
        ctx.out(USAGE);
        return 0;
    }
    if (group === 'auth') {
        if (sub === 'status') {
            ctx.out(`github.com\n  ✓ Logged in to github.com account ${ctx.shell.user} (/home/${ctx.shell.user}/.config/gh/hosts.yml)\n` +
                '  - Active account: true\n  - Git operations protocol: https\n');
            return 0;
        }
        ctx.err('gh auth: only "gh auth status" is available in ShellLab\n');
        return 1;
    }
    if (!['issue', 'pr', 'run', 'workflow', 'api'].includes(group)) {
        ctx.err(`unknown command "${group}" for "gh"\n\nUsage:  gh <command> <subcommand> [flags]\n`);
        return 1;
    }
    if (o.bad) {
        ctx.err(`unknown flag: ${o.bad}\n`);
        return 1;
    }
    const sh = ctx.shell;
    const work = findRepo(sh, sh.cwd);
    if (!work) {
        ctx.err('failed to run git: fatal: not a git repository (or any of the parent directories): .git\n');
        return 1;
    }
    try {
        if (group === 'api') {
            const remote = remoteOf(sh, work);
            if (!remote) {
                throw new GhError('none of the git remotes configured for this repository correspond to the GitHub.com host.\n');
            }
            return ghApi(ctx, remote, o, sub);
        }
        return gh(ctx, work, o, group, sub, rest);
    } catch (e) {
        if (e instanceof GhError) {
            ctx.err(e.message);
            return e.code;
        }
        throw e;
    }
};

export const ghCommands = {gh: ghCommand};
