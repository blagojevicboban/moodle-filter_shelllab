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
 * A simulated GitHub on top of the remote (bare) repository: issues, pull requests, protected branches and Actions runs.
 * The state lives in repo.hub of the remote repository and goes into the snapshot. There is no real GitHub to compare
 * with; the semantics are documented in the README and covered by tests/unit/github.test.mjs.
 *
 * @module     filter_shelllab/engine/github
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-nested-ternary, max-len */

import {parseYaml, YamlError} from './yaml';
import {mergeTrees} from './git_engine';
import {normalizePath} from './vfs';

/** Limits that keep the snapshot small. */
export const HUB_LIMITS = {issues: 60, runs: 40, text: 4000, log: 6000};

const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+(?:[\w.-]+\/[\w.-]+)?#(\d+)/gi;

/**
 * The hub of a remote repository (created when first needed).
 *
 * @param {Object} repo the remote repository
 * @returns {Object}
 */
export const hubOf = (repo) => {
    if (!repo.hub) {
        repo.hub = {next: 1, nextRun: 1, issues: [], prs: [], runs: [], 'protected': [], requireReview: false};
    }
    return repo.hub;
};

/**
 * The remote repository that a work repository calls origin, with its hub and web address, or null.
 *
 * @param {Object} sh the Shell
 * @param {Object} repo
 * @param {string} [name='origin']
 * @returns {{target: Object, hub: Object, owner: string, name: string, slug: string, url: string}|null}
 */
export const remoteOf = (sh, repo, name = 'origin') => {
    const url = repo.remotes[name];
    if (!url) {
        return null;
    }
    const target = sh.repos.get(normalizePath(url, repo.root));
    if (!target) {
        return null;
    }
    const repoName = url.replace(/\/+$/, '').split('/').pop().replace(/\.git$/, '') || 'repo';
    const owner = sh.user;
    return {target, hub: hubOf(target), owner, name: repoName, slug: `${owner}/${repoName}`,
        url: `https://github.com/${owner}/${repoName}`};
};

/**
 * Branch that pull requests merge into by default (HEAD of the remote repository).
 *
 * @param {Object} target
 * @returns {string}
 */
export const defaultBranch = (target) => (target.head.ref || 'refs/heads/main').replace(/^refs\/heads\//, '');

const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}\n...` : s);

/**
 * Numbers of the issues that a text closes ("Fixes #3").
 *
 * @param {string} text
 * @returns {number[]}
 */
export const closingNumbers = (text) => {
    const out = [];
    for (const m of String(text).matchAll(CLOSING)) {
        out.push(parseInt(m[1], 10));
    }
    return out;
};

/**
 * Create an issue.
 *
 * @param {Object} hub
 * @param {Object} data {title, body, author, labels, time}
 * @returns {Object}
 */
export const addIssue = (hub, data) => {
    const issue = {number: hub.next++, title: clip(String(data.title), 200), body: clip(String(data.body || ''), HUB_LIMITS.text),
        state: 'open', author: data.author, labels: (data.labels || []).slice(), comments: [], time: data.time, closedBy: null};
    hub.issues.push(issue);
    return issue;
};

/**
 * Close the issues that a text closes, when it lands on the default branch.
 *
 * @param {Object} hub
 * @param {string} text
 * @param {string} by what closed them (commit id or "#N")
 * @returns {number[]} numbers that were closed
 */
export const closeByText = (hub, text, by) => {
    const done = [];
    for (const n of closingNumbers(text)) {
        const issue = hub.issues.find((i) => i.number === n);
        if (issue && issue.state === 'open') {
            issue.state = 'closed';
            issue.closedBy = by;
            done.push(n);
        }
    }
    return done;
};

/**
 * Commits reachable from `head` but not from `base`, newest first.
 *
 * @param {Object} repo
 * @param {string} base commit id
 * @param {string} head commit id
 * @returns {string[]}
 */
export const commitsBetween = (repo, base, head) => {
    const known = repo.ancestors(base);
    return repo.walk([head]).filter((id) => !known.has(id));
};

// ---------------------------------------------------------------- workflows

const globRe = (glob) => {
    let out = '';
    for (let i = 0; i < glob.length; i++) {
        const c = glob[i];
        if (c === '*' && glob[i + 1] === '*') {
            out += '.*';
            i++;
        } else if (c === '*') {
            out += '[^/]*';
        } else if (c === '?') {
            out += '[^/]';
        } else {
            out += c.replace(/[.+^${}()|\\]/g, '\\$&');
        }
    }
    return new RegExp(`^${out}$`);
};

/**
 * Does the branch pass the branches / branches-ignore filters of an event?
 *
 * @param {*} cfg the value of the event in "on" (null, or a map)
 * @param {string} branch
 * @returns {boolean}
 */
const branchPasses = (cfg, branch) => {
    if (!cfg || typeof cfg !== 'object') {
        return true;
    }
    const list = (v) => (Array.isArray(v) ? v : (v === undefined || v === null ? [] : [v])).map(String);
    const only = list(cfg.branches);
    const ignore = list(cfg['branches-ignore']);
    if (only.length && !only.some((g) => globRe(g).test(branch))) {
        return false;
    }
    return !ignore.some((g) => globRe(g).test(branch));
};

/**
 * Normalise the "on" key of a workflow to {event: config}.
 *
 * @param {*} on
 * @returns {Object}
 */
const eventsOf = (on) => {
    if (typeof on === 'string') {
        return {[on]: null};
    }
    if (Array.isArray(on)) {
        return Object.fromEntries(on.map((e) => [String(e), null]));
    }
    return on && typeof on === 'object' ? on : {};
};

/**
 * Workflow files of a commit: [{path, text}].
 *
 * @param {Object} repo
 * @param {string} sha
 * @returns {Array<{path: string, text: string}>}
 */
export const workflowFiles = (repo, sha) => {
    const out = [];
    for (const [path, e] of repo.filesOf(sha)) {
        if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(path)) {
            out.push({path, text: repo.objects.get(e.hash).content});
        }
    }
    return out.sort((a, b) => (a.path < b.path ? -1 : 1));
};

const lookup = (ctx, key) => {
    const parts = key.split('.');
    let cur = ctx;
    for (const p of parts) {
        if (cur === null || typeof cur !== 'object' || !(p in cur)) {
            return '';
        }
        cur = cur[p];
    }
    return cur === null || typeof cur === 'object' ? '' : String(cur);
};

/**
 * Replace ${{ ... }} with values of the contexts (github, env, runner, matrix, secrets are empty).
 *
 * @param {string} text
 * @param {Object} ctx
 * @returns {string}
 */
const expand = (text, ctx) => String(text).replace(/\$\{\{\s*([^}]*?)\s*\}\}/g, (all, expr) => lookup(ctx, expr));

/**
 * Evaluate a step condition: success(), failure(), always(), a == 'b', a != 'b'; anything else is true.
 *
 * @param {*} cond
 * @param {Object} ctx
 * @param {boolean} failed a step before has failed
 * @returns {boolean}
 */
const condition = (cond, ctx, failed) => {
    if (cond === undefined || cond === null) {
        return !failed;
    }
    if (typeof cond === 'boolean') {
        return cond;
    }
    const e = String(cond).replace(/^\$\{\{\s*|\s*\}\}$/g, '').trim();
    if (e === 'always()') {
        return true;
    }
    if (e === 'failure()') {
        return failed;
    }
    if (e === 'success()') {
        return !failed;
    }
    const m = /^([\w.-]+)\s*(==|!=)\s*'([^']*)'$/.exec(e);
    if (m) {
        const same = lookup(ctx, m[1]) === m[3];
        return (m[2] === '==' ? same : !same) && !failed;
    }
    return !failed;
};

const shq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/**
 * Cartesian product of the matrix axes: [{os: 'a', v: 1}, ...]; [{}] without a matrix.
 *
 * @param {Object} job
 * @returns {Object[]}
 */
const matrixOf = (job) => {
    const m = job.strategy && job.strategy.matrix;
    if (!m || typeof m !== 'object') {
        return [{}];
    }
    let combos = [{}];
    for (const [axis, values] of Object.entries(m)) {
        if (axis === 'include' || axis === 'exclude' || !Array.isArray(values)) {
            continue;
        }
        const next = [];
        for (const c of combos) {
            for (const v of values) {
                next.push(Object.assign({}, c, {[axis]: v}));
            }
        }
        combos = next;
    }
    const exclude = Array.isArray(m.exclude) ? m.exclude : [];
    combos = combos.filter((c) => !exclude.some((x) => Object.entries(x).every(([k, v]) => c[k] === v)));
    return combos.concat(Array.isArray(m.include) ? m.include.filter((x) => x && typeof x === 'object') : []);
};

const stepTitle = (step) => {
    if (step.name) {
        return String(step.name);
    }
    if (step.uses) {
        return `Run ${step.uses}`;
    }
    return `Run ${String(step.run || '').split('\n')[0]}`;
};

/**
 * Run the steps of one job in a copy of the commit; returns the job record.
 *
 * @param {Object} sh
 * @param {string} id job id
 * @param {Object} job
 * @param {Object} base context {github, env}
 * @param {Object} matrix values of the matrix axes
 * @param {string} dir directory with the files of the commit
 * @returns {{name: string, conclusion: string, steps: Array}}
 */
const runJob = (sh, id, job, base, matrix, dir) => {
    const axes = Object.values(matrix).map(String);
    const ctx = Object.assign({}, base, {matrix});
    const name = (job.name ? expand(job.name, ctx) : id) + (axes.length && !job.name ? ` (${axes.join(', ')})` : '');
    const record = {name, conclusion: 'success', steps: [{name: 'Set up job', conclusion: 'success', log: ''}]};
    const env = Object.assign({}, base.env, job.env && typeof job.env === 'object' ? job.env : {});
    let failed = false;
    const steps = Array.isArray(job.steps) ? job.steps : [];
    for (const step of steps) {
        if (!step || typeof step !== 'object') {
            continue;
        }
        const title = expand(stepTitle(step), ctx);
        if (!condition(step.if, ctx, failed)) {
            record.steps.push({name: title, conclusion: 'skipped', log: ''});
            continue;
        }
        const entry = {name: title, conclusion: 'success', log: ''};
        record.steps.push(entry);
        if (!step.run) {
            entry.log = step.uses ? `${step.uses} (simulated, nothing to do)\n` : '';
            continue;
        }
        const stepEnv = Object.assign({}, env, step.env && typeof step.env === 'object' ? step.env : {});
        const exports = Object.entries(Object.assign({}, stepEnv)).map(([k, v]) => `export ${k}=${shq(expand(v, ctx))}`);
        const wd = step['working-directory'] || (job.defaults && job.defaults.run && job.defaults.run['working-directory']);
        const script = `cd ${shq(wd ? normalizePath(expand(wd, ctx), dir) : dir)} || exit 1\n${exports.join('\n')}\nset -e\nset -o pipefail\n` +
            `${expand(step.run, ctx)}\n`;
        const pipe = {kind: 'pipe', buf: ''};
        const savedStatus = sh.status;
        const savedCwd = sh.cwd;
        let status;
        try {
            status = sh.runText(script, '', {'0': null, '1': pipe, '2': pipe}, false).status;
        } catch (e) {
            if (e && e.reason) {
                pipe.buf += `shelllab: stopped (${e.reason})\n`;
                status = 1;
            } else {
                throw e;
            }
        } finally {
            sh.status = savedStatus;
            sh.cwd = savedCwd;
        }
        entry.log = clip(pipe.buf, HUB_LIMITS.log);
        if (status !== 0) {
            entry.log += `Error: Process completed with exit code ${status}.\n`;
            if (step['continue-on-error'] === true) {
                entry.conclusion = 'success';
            } else {
                entry.conclusion = 'failure';
                failed = true;
            }
        }
    }
    record.steps.push({name: 'Complete job', conclusion: 'success', log: ''});
    record.conclusion = failed ? 'failure' : 'success';
    return record;
};

/**
 * Run one workflow for a commit and store the run in the hub.
 *
 * @param {Object} sh
 * @param {Object} remote result of remoteOf()
 * @param {Object} wf {path, text}
 * @param {Object} ev {event, branch, sha, title}
 * @returns {Object} the run
 */
const runWorkflow = (sh, remote, wf, ev) => {
    const {hub, target} = remote;
    const run = {id: hub.nextRun++, workflow: wf.path.replace(/^.*\//, ''), path: wf.path, event: ev.event, branch: ev.branch,
        sha: ev.sha, title: clip(ev.title, 200), status: 'completed', conclusion: 'success', actor: sh.user, time: sh.clock,
        jobs: [], error: null};
    hub.runs.push(run);
    if (hub.runs.length > HUB_LIMITS.runs) {
        hub.runs.shift();
    }
    let doc;
    try {
        doc = parseYaml(wf.text);
    } catch (e) {
        if (!(e instanceof YamlError)) {
            throw e;
        }
        run.conclusion = 'failure';
        run.error = `Invalid workflow file: ${wf.path}: ${e.message}`;
        run.workflow = wf.path;
        return run;
    }
    if (!doc || typeof doc !== 'object' || !doc.jobs || typeof doc.jobs !== 'object') {
        run.conclusion = 'failure';
        run.error = `Invalid workflow file: ${wf.path}: no jobs defined`;
        run.workflow = wf.path;
        return run;
    }
    if (doc.name) {
        run.workflow = String(doc.name);
    }
    const dir = `/tmp/.shelllab-run-${run.id}`;
    const savedStatus = sh.status;
    sh.status = 0;
    sh.runText(`mkdir -p ${shq(dir)}`, '', {'0': null, '1': {kind: 'pipe', buf: ''}, '2': {kind: 'pipe', buf: ''}}, false);
    sh.status = savedStatus;
    const asRoot = {uid: sh.vfs.uid, gid: sh.vfs.gid};
    for (const [path, e] of target.filesOf(ev.sha)) {
        const full = `${dir}/${path}`;
        const parent = full.slice(0, full.lastIndexOf('/'));
        let p = '';
        for (const part of parent.split('/').filter(Boolean)) {
            p += `/${part}`;
            if (!sh.vfs.exists(p, '/', false)) {
                sh.vfs.mkdir(p, '/');
            }
        }
        const node = sh.vfs.writeFile(full, '/', target.objects.get(e.hash).content);
        if (e.mode === '100755') {
            node.mode = 0o755;
        }
    }
    void asRoot;
    const github = {sha: ev.sha, ref: `refs/heads/${ev.branch}`, 'ref_name': ev.branch, 'event_name': ev.event, actor: sh.user,
        repository: remote.slug, workspace: dir, 'run_id': run.id, 'run_number': run.id, 'server_url': 'https://github.com',
        workflow: run.workflow};
    const base = {github, env: Object.assign({}, doc.env && typeof doc.env === 'object' ? doc.env : {}),
        runner: {os: 'Linux', arch: 'X64'}, secrets: {}};
    // Environment of every step, as on the runner.
    Object.assign(base.env, {CI: 'true', GITHUB_ACTIONS: 'true', GITHUB_SHA: ev.sha, GITHUB_REF: github.ref,
        GITHUB_REF_NAME: ev.branch, GITHUB_REPOSITORY: remote.slug, GITHUB_WORKSPACE: dir, GITHUB_EVENT_NAME: ev.event,
        GITHUB_ACTOR: sh.user, GITHUB_RUN_ID: String(run.id)});
    const done = new Map();
    const jobs = Object.entries(doc.jobs).filter(([, j]) => j && typeof j === 'object');
    let progress = true;
    while (done.size < jobs.length && progress) {
        progress = false;
        for (const [id, job] of jobs) {
            if (done.has(id)) {
                continue;
            }
            const needs = (Array.isArray(job.needs) ? job.needs : (job.needs ? [job.needs] : [])).map(String);
            if (!needs.every((n) => done.has(n))) {
                continue;
            }
            progress = true;
            if (needs.some((n) => done.get(n) !== 'success')) {
                run.jobs.push({name: job.name ? String(job.name) : id, conclusion: 'skipped', steps: []});
                done.set(id, 'skipped');
                continue;
            }
            let worst = 'success';
            for (const matrix of matrixOf(job)) {
                const rec = runJob(sh, id, job, base, matrix, dir);
                run.jobs.push(rec);
                if (rec.conclusion !== 'success') {
                    worst = rec.conclusion;
                }
            }
            done.set(id, worst);
        }
    }
    for (const [id, job] of jobs) {
        if (!done.has(id)) {
            run.jobs.push({name: job.name ? String(job.name) : id, conclusion: 'skipped', steps: []});
        }
    }
    run.conclusion = run.jobs.some((j) => j.conclusion === 'failure') ? 'failure' : 'success';
    const saved = sh.status;
    sh.runText(`rm -rf ${shq(dir)}`, '', {'0': null, '1': {kind: 'pipe', buf: ''}, '2': {kind: 'pipe', buf: ''}}, false);
    sh.status = saved;
    return run;
};

/**
 * Start the workflows of a commit that listen to an event.
 *
 * @param {Object} sh
 * @param {Object} remote
 * @param {string} event push or pull_request
 * @param {string} branch branch of the push, or the base branch of the pull request
 * @param {string} sha commit to check out
 * @param {string} title
 * @returns {Object[]} runs
 */
export const triggerWorkflows = (sh, remote, event, branch, sha, title) => {
    const runs = [];
    for (const wf of workflowFiles(remote.target, sha)) {
        let on;
        try {
            on = eventsOf(parseYaml(wf.text).on);
        } catch (e) {
            if (!(e instanceof YamlError)) {
                throw e;
            }
            // A broken file runs as a failed run so that the student sees it.
            runs.push(runWorkflow(sh, remote, wf, {event, branch, sha, title}));
            continue;
        }
        if (Object.prototype.hasOwnProperty.call(on, event) && branchPasses(on[event], branch)) {
            runs.push(runWorkflow(sh, remote, wf, {event, branch, sha, title}));
        }
    }
    return runs;
};

// ---------------------------------------------------------------- pull requests

/**
 * Add a pull request.
 *
 * @param {Object} hub
 * @param {Object} data {title, body, head, base, author, time}
 * @returns {Object}
 */
export const addPull = (hub, data) => {
    const pr = {number: hub.next++, title: clip(String(data.title), 200), body: clip(String(data.body || ''), HUB_LIMITS.text),
        state: 'open', head: data.head, base: data.base, author: data.author, comments: [], reviews: [], labels: [],
        time: data.time, mergedBy: null, mergeCommit: null, method: null};
    hub.prs.push(pr);
    return pr;
};

/**
 * Why a pull request cannot be merged, or null.
 *
 * @param {Object} remote
 * @param {Object} pr
 * @returns {string|null}
 */
export const mergeBlocker = (remote, pr) => {
    const t = remote.target;
    const head = t.refs.get(`refs/heads/${pr.head}`);
    const base = t.refs.get(`refs/heads/${pr.base}`);
    if (!head || !base) {
        return 'the branch does not exist';
    }
    const baseFiles = t.filesOf(t.mergeBase(base, head));
    const {conflicts} = mergeTrees(t, baseFiles, t.filesOf(base), t.filesOf(head), {ours: pr.base, theirs: pr.head});
    if (conflicts.length) {
        return 'the merge commit cannot be cleanly created.';
    }
    if (remote.hub.requireReview) {
        const latest = new Map();
        pr.reviews.forEach((r) => latest.set(r.author, r.state));
        const states = [...latest.values()];
        if (states.includes('CHANGES_REQUESTED')) {
            return 'changes were requested.';
        }
        if (!states.includes('APPROVED')) {
            return 'at least 1 approving review is required.';
        }
    }
    return null;
};

/**
 * Merge a pull request in the remote repository.
 *
 * @param {Object} sh
 * @param {Object} remote
 * @param {Object} pr
 * @param {string} method merge, squash or rebase
 * @param {boolean} deleteBranch
 * @returns {string} id of the new tip of the base branch
 */
export const mergePull = (sh, remote, pr, method, deleteBranch) => {
    const t = remote.target;
    const headId = t.refs.get(`refs/heads/${pr.head}`);
    const baseId = t.refs.get(`refs/heads/${pr.base}`);
    const who = {name: sh.user, email: `${sh.user}@users.noreply.github.com`, time: sh.clock, tz: '+0000'};
    const baseFiles = t.filesOf(t.mergeBase(baseId, headId));
    let tip;
    if (method === 'rebase') {
        let cur = baseId;
        const commits = commitsBetween(t, baseId, headId).reverse();
        for (const id of commits) {
            const c = t.objects.get(id);
            const parentFiles = t.filesOf(c.parents[0]);
            const merged = mergeTrees(t, parentFiles, t.filesOf(cur), t.filesOf(id), {ours: pr.base, theirs: pr.head});
            cur = t.put({type: 'commit', tree: t.writeTree(merged.result), parents: [cur], author: c.author,
                committer: who, message: c.message});
        }
        tip = cur;
    } else {
        const merged = mergeTrees(t, baseFiles, t.filesOf(baseId), t.filesOf(headId), {ours: pr.base, theirs: pr.head});
        const tree = t.writeTree(merged.result);
        if (method === 'squash') {
            const msgs = commitsBetween(t, baseId, headId).reverse().map((id) => `* ${t.objects.get(id).message.split('\n')[0]}`);
            tip = t.put({type: 'commit', tree, parents: [baseId], author: who, committer: who,
                message: `${pr.title} (#${pr.number})\n\n${msgs.join('\n')}\n`});
        } else {
            tip = t.put({type: 'commit', tree, parents: [baseId, headId], author: who, committer: who,
                message: `Merge pull request #${pr.number} from ${remote.owner}/${pr.head}\n\n${pr.title}\n`});
        }
    }
    t.refs.set(`refs/heads/${pr.base}`, tip);
    pr.state = 'merged';
    pr.mergedBy = sh.user;
    pr.mergeCommit = tip;
    pr.method = method;
    if (pr.base === defaultBranch(t)) {
        const texts = [pr.title, pr.body, ...commitsBetween(t, baseId, headId).map((id) => t.objects.get(id).message)];
        closeByText(remote.hub, texts.join('\n'), `#${pr.number}`);
    }
    if (deleteBranch) {
        t.refs.delete(`refs/heads/${pr.head}`);
    }
    triggerWorkflows(sh, remote, 'push', pr.base, tip, t.objects.get(tip).message.split('\n')[0]);
    return tip;
};

// ---------------------------------------------------------------- hooks used by git push

/**
 * Hooks that the git engine calls around a push to a remote repository.
 */
export const githubHooks = {
    /**
     * Error text of a push that the remote refuses, or null.
     *
     * @param {Object} target remote repository
     * @param {string} branch
     * @param {string} url
     * @param {string} from name of the source ref
     * @returns {string|null}
     */
    refuse(target, branch, url, from) {
        if (!target.hub || !target.hub.protected.includes(branch)) {
            return null;
        }
        return `remote: error: GH006: Protected branch update failed for refs/heads/${branch}.\n` +
            'remote: error: Changes must be made through a pull request.\n' +
            `To ${url}\n ! [remote rejected] ${from} -> ${branch} (protected branch hook declined)\n` +
            `error: failed to push some refs to '${url}'\n`;
    },

    /**
     * After a successful push: close issues, start workflows.
     *
     * @param {Object} sh
     * @param {Object} work the work repository that pushed
     * @param {Object} target the remote repository
     * @param {string} branch
     * @param {string|null} oldId
     * @param {string} newId
     * @param {string} remoteName
     */
    pushed(sh, work, target, branch, oldId, newId, remoteName) {
        if (!target.hub && !workflowFiles(target, newId).length) {
            return;
        }
        const remote = remoteOf(sh, work, remoteName);
        if (!remote) {
            return;
        }
        if (branch === defaultBranch(target)) {
            const seen = oldId ? target.ancestors(oldId) : new Set();
            for (const id of target.walk([newId])) {
                if (!seen.has(id)) {
                    closeByText(remote.hub, target.objects.get(id).message, id.slice(0, 7));
                }
            }
        }
        const title = target.objects.get(newId).message.split('\n')[0];
        triggerWorkflows(sh, remote, 'push', branch, newId, title);
        for (const pr of remote.hub.prs) {
            if (pr.state === 'open' && pr.head === branch) {
                triggerWorkflows(sh, remote, 'pull_request', pr.base, newId, pr.title);
            }
        }
    },
};

/**
 * Fill the hub of a remote repository from a scenario: {protected: ['main'], requireReview: true, issues: [{title, body,
 * author, labels, closed}], prs: [{title, body, head, base, author, reviews: [{author, state}]}]}.
 *
 * @param {Object} sh
 * @param {string} path absolute path of the remote repository
 * @param {Object} cfg
 */
export const seedHub = (sh, path, cfg) => {
    const target = sh.repos.get(path);
    if (!target) {
        return;
    }
    const hub = hubOf(target);
    const time = sh.clock - 3600;
    hub.protected = Array.isArray(cfg.protected) ? cfg.protected.map(String) : [];
    hub.requireReview = !!cfg.requireReview;
    for (const i of Array.isArray(cfg.issues) ? cfg.issues : []) {
        const issue = addIssue(hub, {title: i.title, body: i.body, author: i.author || 'teacher', labels: i.labels, time});
        if (i.closed) {
            issue.state = 'closed';
        }
    }
    for (const p of Array.isArray(cfg.prs) ? cfg.prs : []) {
        const pr = addPull(hub, {title: p.title, body: p.body, head: p.head, base: p.base || defaultBranch(target),
            author: p.author || 'teacher', time});
        for (const r of Array.isArray(p.reviews) ? p.reviews : []) {
            pr.reviews.push({author: String(r.author), state: String(r.state || 'COMMENTED'), body: String(r.body || ''), time});
        }
    }
};
