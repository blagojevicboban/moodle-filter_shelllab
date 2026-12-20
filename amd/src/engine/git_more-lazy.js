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
 * More git subcommands (phase 2): diff, show, log with formats, graph and patches, reset, restore, revert, tag, mv,
 * rm with the safety checks of git, cat-file. The helpers of the engine come in as a parameter (no circular import).
 *
 * @module     filter_shelllab/engine/git_more-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {compareBytes} from './vfs-lazy';
import {filePatch, nameStatus, sideChanges} from './git_diff-lazy';
import {Graph, graphOrder} from './git_graph-lazy';
import {globRegex} from './glob-lazy';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ambiguousMsg = (a) => `ambiguous argument '${a}': unknown revision or path not in the working tree.\n` +
    "Use '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'";

/**
 * A date in one of git's formats.
 *
 * @param {number} t seconds
 * @param {string} style default, short, iso, iso-strict, unix, relative, raw, rfc
 * @param {number} now virtual clock, for relative dates
 * @returns {string}
 */
export const formatDate = (t, style, now) => {
    const d = new Date(t * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    const ymd = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const hms = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    switch (style) {
        case 'short':
            return ymd;
        case 'iso':
            return `${ymd} ${hms} +0000`;
        case 'iso-strict':
            return `${ymd}T${hms}+00:00`;
        case 'unix':
            return String(t);
        case 'raw':
            return `${t} +0000`;
        case 'rfc':
            return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${hms} +0000`;
        case 'relative': {
            const s = Math.max(0, now - t);
            const ago = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
            if (s < 90) {
                return ago(s, 'second');
            }
            if (s < 90 * 60) {
                return ago(Math.round(s / 60), 'minute');
            }
            if (s < 36 * 3600) {
                return ago(Math.round(s / 3600), 'hour');
            }
            if (s < 14 * 86400) {
                return ago(Math.round(s / 86400), 'day');
            }
            if (s < 70 * 86400) {
                return ago(Math.round(s / (7 * 86400)), 'week');
            }
            return ago(Math.round(s / (30 * 86400)), 'month');
        }
        default:
            return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${hms} ${d.getUTCFullYear()} +0000`;
    }
};

/**
 * The commands, built on the helpers of the engine.
 *
 * @param {Object} H helpers of git_engine
 * @returns {Object} subcommand name => implementation
 */
export const moreCommands = (H) => {
    const {GitError, fatal, compare, workFiles, blobContent, hashOfNode, modeOf, checkoutFile, removeFile, relPath, cleanup,
        diffstat, under, toRepoPath, person, mergeTrees, applyMerge, checkInTheWay, commitSummary, setHead} = H;

    const contentOf = (repo, e) => ({hash: e.hash, mode: e.mode, content: repo.objects.get(e.hash).content});
    const commitSide = (repo, id) => new Map([...repo.filesOf(id)].map(([p, e]) => [p, contentOf(repo, e)]));
    const indexSide = (repo) => new Map([...repo.index].filter(([, e]) => !e.conflict).map(([p, e]) => [p, contentOf(repo, e)]));
    const nodeSide = (node) => ({hash: hashOfNode(node), mode: modeOf(node), content: blobContent(node)});

    /**
     * Decorations of a commit as git prints them: HEAD first, then the refs in reverse order of their full names.
     *
     * @param {Object} repo
     * @param {string} id
     * @returns {string[]}
     */
    const decorations = (repo, id) => {
        const names = [];
        const headId = repo.headCommit();
        const current = repo.head.ref || null;
        if (id === headId) {
            names.push(repo.head.detached ? 'HEAD' : `HEAD -> ${repo.branch()}`);
        }
        const refs = [...repo.refs.keys()].filter((r) => repo.peel(repo.refs.get(r)) === id && r !== current)
            .sort(compareBytes).reverse();
        for (const r of refs) {
            if (r.startsWith('refs/heads/')) {
                names.push(r.slice(11));
            } else if (r.startsWith('refs/tags/')) {
                names.push(`tag: ${r.slice(10)}`);
            } else if (r.startsWith('refs/remotes/')) {
                names.push(r.slice(13));
            }
        }
        return names;
    };

    /**
     * Split the arguments of diff, log and show into options, revisions and paths.
     *
     * @param {Object} sh
     * @param {Object} repo
     * @param {string[]} args
     * @param {Function} isOption (arg, next) => number of arguments it takes (0 = not an option)
     * @returns {{opts: string[][], revs: string[], paths: string[]}}
     */
    const splitArgs = (sh, repo, args, isOption) => {
        const opts = [];
        const revs = [];
        const paths = [];
        let dash = false;
        const work = workFiles(sh, repo);
        for (let i = 0; i < args.length; i++) {
            const a = args[i];
            if (dash) {
                paths.push(a);
                continue;
            }
            if (a === '--') {
                dash = true;
                continue;
            }
            if (a.startsWith('-') && a !== '-') {
                const n = isOption(a);
                opts.push(args.slice(i, i + 1 + Math.max(0, n - 1)));
                i += Math.max(0, n - 1);
                continue;
            }
            const range = /^(.*?)\.\.(.*)$/.exec(a);
            const isRev = range ? (repo.resolve(range[1] || 'HEAD') && repo.resolve(range[2] || 'HEAD'))
                : repo.resolveObject(a);
            if (isRev && !paths.length) {
                revs.push(a);
                continue;
            }
            const p = toRepoPath(sh, repo, a);
            if (p !== null && ([...work.keys()].some((w) => under(w, p)) || [...repo.index.keys()].some((w) => under(w, p)))) {
                paths.push(a);
                continue;
            }
            throw fatal(ambiguousMsg(a));
        }
        return {opts, revs, paths: paths.map((p) => toRepoPath(sh, repo, p) ?? p)};
    };

    const filterSide = (side, paths) => (paths.length ? new Map([...side].filter(([p]) => paths.some((s) => under(p, s)))) : side);

    /**
     * Output of a list of changes in the chosen format.
     *
     * @param {Object} repo
     * @param {Array} list
     * @param {Object} f {stat, nameOnly, nameStatus, patch, context}
     * @returns {string}
     */
    const changesText = (repo, list, f) => {
        if (f.nameOnly) {
            return list.map((c) => `${c.path}\n`).join('');
        }
        if (f.nameStatus) {
            return nameStatus(list);
        }
        let out = '';
        if (f.stat) {
            out += diffstat(list, false);
        }
        if (f.patch) {
            out += list.map((c) => filePatch(c, (id) => repo.short(id), f.context)).join('');
        }
        return out;
    };

    /**
     * Options shared by diff, log and show; returns the number of arguments an option takes.
     *
     * @param {string} a
     * @returns {number}
     */
    const optionArity = (a) => (['-n', '-U', '--date', '-s'].includes(a) && a !== '-s' ? 2 : 1);

    /**
     * Read the format options.
     *
     * @param {string[][]} opts
     * @returns {Object}
     */
    const readFormat = (opts) => {
        const f = {stat: false, nameOnly: false, nameStatus: false, patch: null, context: 3, date: 'default', pretty: 'medium',
            format: null, terminator: true, graph: false, oneline: false, max: Infinity, all: false, decorate: null,
            quiet: false, exitCode: false, noPatch: false, cached: false};
        for (const [a, v] of opts) {
            if (a === '--stat') {
                f.stat = true;
            } else if (a === '--name-only') {
                f.nameOnly = true;
            } else if (a === '--name-status') {
                f.nameStatus = true;
            } else if (a === '-p' || a === '-u' || a === '--patch') {
                f.patch = true;
            } else if (a === '-s' || a === '--no-patch') {
                f.noPatch = true;
            } else if (a === '-U') {
                f.context = Number(v);
            } else if (/^-U\d+$/.test(a)) {
                f.context = Number(a.slice(2));
            } else if (a.startsWith('--unified=')) {
                f.context = Number(a.slice(10));
            } else if (a === '--date') {
                f.date = v;
            } else if (a.startsWith('--date=')) {
                f.date = a.slice(7);
            } else if (a === '--oneline') {
                f.pretty = 'oneline';
                f.oneline = true;
            } else if (a.startsWith('--format=') || a.startsWith('--pretty=')) {
                const val = a.slice(a.indexOf('=') + 1);
                if (val.startsWith('format:')) {
                    f.format = val.slice(7);
                    f.terminator = false;
                } else if (val.startsWith('tformat:')) {
                    f.format = val.slice(8);
                } else if (['oneline', 'short', 'medium', 'full', 'fuller', 'raw'].includes(val)) {
                    f.pretty = val;
                } else if (a.startsWith('--format=') || val.includes('%')) {
                    f.format = val;
                }
            } else if (a === '--graph') {
                f.graph = true;
            } else if (a === '-n') {
                f.max = Number(v);
            } else if (/^-n?\d+$/.test(a)) {
                f.max = Number(a.replace(/^-n?/, ''));
            } else if (a.startsWith('--max-count=')) {
                f.max = Number(a.slice(12));
            } else if (a === '--all') {
                f.all = true;
            } else if (a === '--decorate' || a.startsWith('--decorate=')) {
                f.decorate = a !== '--decorate=no';
            } else if (a === '--no-decorate') {
                f.decorate = false;
            } else if (a === '--quiet') {
                f.quiet = true;
                f.exitCode = true;
            } else if (a === '--exit-code') {
                f.exitCode = true;
            } else if (a === '--cached' || a === '--staged') {
                f.cached = true;
            }
        }
        return f;
    };

    /**
     * Expand a --format string for a commit.
     *
     * @param {Object} sh
     * @param {Object} repo
     * @param {string} id
     * @param {string} fmt
     * @param {Object} f format options (date style)
     * @returns {string}
     */
    const expand = (sh, repo, id, fmt, f) => {
        const c = repo.objects.get(id);
        const msg = c.message;
        const paras = msg.split(/\n\n/);
        const subject = paras[0].replace(/\n$/, '').split('\n').join(' ');
        const body = msg.includes('\n\n') ? msg.slice(msg.indexOf('\n\n') + 2) : '';
        const deco = decorations(repo, id);
        const date = (p, style) => formatDate(p.time, style || f.date, sh.clock);
        const colors = {red: '\x1b[31m', green: '\x1b[32m', blue: '\x1b[34m', reset: '\x1b[m'};
        const map = {
            H: id, h: repo.short(id), T: c.tree, t: repo.short(c.tree), P: c.parents.join(' '),
            p: c.parents.map((p) => repo.short(p)).join(' '), s: subject, b: body, B: msg,
            an: c.author.name, ae: c.author.email, aN: c.author.name, aE: c.author.email, ad: date(c.author),
            ar: date(c.author, 'relative'), at: String(c.author.time), ai: date(c.author, 'iso'), as: date(c.author, 'short'),
            aI: date(c.author, 'iso-strict'), cn: c.committer.name, ce: c.committer.email, cd: date(c.committer),
            cr: date(c.committer, 'relative'), ct: String(c.committer.time), ci: date(c.committer, 'iso'),
            cs: date(c.committer, 'short'), cI: date(c.committer, 'iso-strict'),
            d: deco.length ? ` (${deco.join(', ')})` : '', D: deco.join(', '), n: '\n', '%': '%',
        };
        return fmt.replace(/%(C\((\w+)\)|C(red|green|blue|reset)|a[nNeEdrtisI]|c[nNeEdrtisI]|[HhTtPpsbBdDn%])/g,
            (m, key, paren, short) => {
                if (paren || short) {
                    return colors[paren || short] ?? '';
                }
                return map[key] ?? m;
            });
    };

    /**
     * The text of one commit in a built-in format (without the separator between commits).
     *
     * @param {Object} sh
     * @param {Object} repo
     * @param {string} id
     * @param {Object} f
     * @param {boolean} decorate
     * @returns {string} ends with a newline except for oneline
     */
    const commitText = (sh, repo, id, f, decorate) => {
        const c = repo.objects.get(id);
        const deco = decorate ? decorations(repo, id) : [];
        const d = deco.length ? ` (${deco.join(', ')})` : '';
        if (f.format !== null) {
            return expand(sh, repo, id, f.format, f);
        }
        if (f.pretty === 'oneline') {
            return `${f.oneline ? repo.short(id) : id}${d} ${c.message.split('\n')[0]}`;
        }
        let out = `commit ${id}${d}\n`;
        if (c.parents.length > 1) {
            out += `Merge: ${c.parents.map((p) => repo.short(p)).join(' ')}\n`;
        }
        out += `Author: ${c.author.name} <${c.author.email}>\n`;
        if (f.pretty === 'full' || f.pretty === 'fuller') {
            if (f.pretty === 'fuller') {
                out += `AuthorDate: ${formatDate(c.author.time, f.date, sh.clock)}\n`;
            }
            out += `Commit: ${f.pretty === 'fuller' ? '    ' : ''}${c.committer.name} <${c.committer.email}>\n`;
            if (f.pretty === 'fuller') {
                out += `CommitDate: ${formatDate(c.committer.time, f.date, sh.clock)}\n`;
            }
        } else if (f.pretty !== 'short') {
            out += `Date:   ${formatDate(c.author.time, f.date, sh.clock)}\n`;
        }
        const msg = f.pretty === 'short' ? c.message.split('\n\n')[0].replace(/\n?$/, '\n') : c.message;
        out += '\n' + msg.replace(/\n$/, '').split('\n').map((l) => `    ${l}`.replace(/^ +$/, '    ')).join('\n') + '\n';
        return out;
    };

    /**
     * The diff of a commit against its first parent (none for merges), for log -p, log --stat and show.
     *
     * @param {Object} repo
     * @param {string} id
     * @param {Object} f
     * @param {string[]} paths
     * @returns {string}
     */
    const commitDiff = (repo, id, f, paths) => {
        const c = repo.objects.get(id);
        if (c.parents.length > 1) {
            return '';
        }
        const prev = filterSide(commitSide(repo, c.parents[0] || null), paths);
        const list = sideChanges(prev, filterSide(commitSide(repo, id), paths));
        return changesText(repo, list, f);
    };

    /**
     * Does a commit change one of the paths (TREESAME simplification for path limited logs)?
     *
     * @param {Object} repo
     * @param {string} id
     * @param {string[]} paths
     * @returns {boolean}
     */
    const touches = (repo, id, paths) => {
        const c = repo.objects.get(id);
        const mine = filterSide(repo.filesOf(id), paths);
        const same = (p) => {
            const theirs = filterSide(repo.filesOf(p), paths);
            return mine.size === theirs.size && [...mine].every(([k, e]) => theirs.get(k)?.hash === e.hash &&
                theirs.get(k)?.mode === e.mode);
        };
        if (!c.parents.length) {
            return mine.size > 0;
        }
        return !c.parents.some(same);
    };

    const SUB = {
        diff(ctx, args, repo) {
            const sh = ctx.shell;
            const {opts, revs, paths} = splitArgs(sh, repo, args, optionArity);
            const f = readFormat(opts);
            const patch = !f.stat && !f.nameOnly && !f.nameStatus;
            let before;
            let after;
            let renames = true;
            const range = revs.length === 1 ? /^(.*?)\.\.(.*)$/.exec(revs[0]) : null;
            if (range) {
                before = commitSide(repo, repo.resolve(range[1] || 'HEAD'));
                after = commitSide(repo, repo.resolve(range[2] || 'HEAD'));
            } else if (revs.length >= 2) {
                before = commitSide(repo, repo.resolve(revs[0]));
                after = commitSide(repo, repo.resolve(revs[1]));
            } else if (revs.length === 1) {
                before = commitSide(repo, repo.resolve(revs[0]));
                if (f.cached) {
                    after = indexSide(repo);
                } else {
                    const work = workFiles(sh, repo);
                    after = new Map();
                    for (const p of repo.index.keys()) {
                        if (work.has(p) && !repo.index.get(p).conflict) {
                            after.set(p, nodeSide(work.get(p)));
                        }
                    }
                }
            } else if (f.cached) {
                before = commitSide(repo, repo.headCommit());
                after = indexSide(repo);
            } else {
                before = indexSide(repo);
                const work = workFiles(sh, repo);
                after = new Map();
                for (const p of before.keys()) {
                    if (work.has(p)) {
                        after.set(p, nodeSide(work.get(p)));
                    }
                }
                renames = false;
            }
            const list = sideChanges(filterSide(before, paths), filterSide(after, paths), renames);
            if (!f.quiet) {
                ctx.out(changesText(repo, list, Object.assign({}, f, {patch: patch || f.patch})));
            }
            return f.exitCode && list.length ? 1 : 0;
        },

        show(ctx, args, repo) {
            const sh = ctx.shell;
            const {opts, revs, paths} = splitArgs(sh, repo, args, optionArity);
            const f = readFormat(opts);
            const targets = revs.length ? revs : ['HEAD'];
            let out = '';
            targets.forEach((rev, n) => {
                const id = repo.resolveObject(rev);
                if (!id) {
                    throw fatal(ambiguousMsg(rev));
                }
                const obj = repo.objects.get(id);
                if (obj.type === 'blob') {
                    out += obj.content;
                    return;
                }
                let commit = id;
                if (obj.type === 'tag') {
                    out += `tag ${obj.tag}\nTagger: ${obj.tagger.name} <${obj.tagger.email}>\n` +
                        `Date:   ${formatDate(obj.tagger.time, f.date, sh.clock)}\n\n${obj.message}\n`;
                    commit = repo.peel(id);
                }
                if (n > 0 && f.format === null && f.pretty !== 'oneline') {
                    out += '\n';
                }
                const text = commitText(sh, repo, commit, f, !!f.decorate);
                out += text + (text.endsWith('\n') || !f.terminator ? '' : '\n');
                if (!f.noPatch) {
                    const diffText = commitDiff(repo, commit, Object.assign({}, f,
                        {patch: f.patch !== false && !f.stat && !f.nameOnly && !f.nameStatus}), paths);
                    if (diffText) {
                        out += (f.pretty === 'oneline' && f.format === null ? '' : '\n') + diffText;
                    }
                }
            });
            ctx.out(out);
            return 0;
        },

        log(ctx, args, repo) {
            const sh = ctx.shell;
            const {opts, revs, paths} = splitArgs(sh, repo, args, optionArity);
            const f = readFormat(opts);
            const decorate = f.decorate ?? sh.tty;
            let starts = [];
            const exclude = new Set();
            for (const r of revs) {
                const range = /^(.*?)\.\.(.*)$/.exec(r);
                if (range) {
                    repo.ancestors(repo.resolve(range[1] || 'HEAD')).forEach((x) => exclude.add(x));
                    starts.push(repo.resolve(range[2] || 'HEAD'));
                } else if (r.startsWith('^')) {
                    repo.ancestors(repo.resolve(r.slice(1))).forEach((x) => exclude.add(x));
                } else {
                    starts.push(repo.resolve(r));
                }
            }
            if (f.all) {
                starts = [repo.headCommit(), ...[...repo.refs.keys()].sort().map((r) => repo.peel(repo.refs.get(r))), ...starts];
            }
            starts = starts.filter(Boolean);
            if (!revs.length && !f.all) {
                const head = repo.headCommit();
                if (!head) {
                    throw fatal(`your current branch '${repo.branch()}' does not have any commits yet`);
                }
                starts = [head];
            }
            let ids = repo.walk(starts).filter((id) => !exclude.has(id));
            if (paths.length) {
                ids = ids.filter((id) => touches(repo, id, paths));
            }
            if (f.graph) {
                ids = graphOrder(repo, ids);
            }
            ids = ids.slice(0, f.max);
            const withDiff = f.patch || f.stat || f.nameOnly || f.nameStatus;
            const builtIn = f.format === null;
            const separated = builtIn && f.pretty !== 'oneline';
            const graph = f.graph ? new Graph(repo) : null;
            let out = '';
            ids.forEach((id, n) => {
                let text = commitText(sh, repo, id, f, decorate);
                if (withDiff && !f.noPatch) {
                    const d = commitDiff(repo, id, Object.assign({}, f, {patch: !!f.patch}), paths);
                    if (d) {
                        if (!text.endsWith('\n')) {
                            text += '\n';
                        }
                        text += (separated || !builtIn ? '\n' : '') + d;
                    }
                }
                if (graph) {
                    if (n > 0 && (separated || !f.terminator)) {
                        out += (separated ? graph.padding() : '') + '\n';
                    }
                    graph.update(id);
                    out += graph.showCommit();
                    out += graph.commitMessage(text);
                    if (f.terminator && !text.endsWith('\n')) {
                        out += '\n';
                    }
                    return;
                }
                if (n > 0 && (separated || !f.terminator)) {
                    out += '\n';
                }
                out += text;
                if (f.terminator && !text.endsWith('\n')) {
                    out += '\n';
                }
            });
            ctx.out(out);
            return 0;
        },

        reset(ctx, args, repo) {
            const sh = ctx.shell;
            let mode = null;
            let quiet = false;
            const rest = [];
            let dash = -1;
            args.forEach((a, i) => {
                if (a === '--soft' || a === '--mixed' || a === '--hard') {
                    mode = a.slice(2);
                } else if (a === '-q' || a === '--quiet') {
                    quiet = true;
                } else if (a === '--') {
                    dash = rest.length;
                } else {
                    rest.push(a);
                }
                void i;
            });
            let rev = 'HEAD';
            let specs = [];
            if (dash >= 0) {
                rev = rest.slice(0, dash)[0] || 'HEAD';
                specs = rest.slice(dash);
            } else if (rest.length) {
                const p0 = toRepoPath(sh, repo, rest[0]);
                const isPath = p0 !== null && (repo.index.has(p0) || workFiles(sh, repo).has(p0));
                if (repo.resolve(rest[0]) || !isPath) {
                    rev = rest[0];
                    specs = rest.slice(1);
                } else {
                    specs = rest;
                }
            }
            const target = repo.resolve(rev);
            if (!target && !(rev === 'HEAD' && !repo.headCommit())) {
                throw fatal(ambiguousMsg(rev));
            }
            const unstagedText = () => {
                const st = compare(sh, repo);
                return st.unstaged.length ? 'Unstaged changes after reset:\n' +
                    st.unstaged.map((c) => `${c.status}\t${c.path}\n`).join('') : '';
            };
            if (specs.length) {
                if (mode === 'hard' || mode === 'soft') {
                    throw fatal(`Cannot do ${mode} reset with paths.`);
                }
                const files = repo.filesOf(target);
                for (const s of specs) {
                    const p = toRepoPath(sh, repo, s) ?? s;
                    for (const k of [...repo.index.keys()].filter((x) => under(x, p))) {
                        repo.index.delete(k);
                    }
                    for (const [k, e] of files) {
                        if (under(k, p)) {
                            repo.index.set(k, {hash: e.hash, mode: e.mode});
                        }
                    }
                }
                if (!quiet) {
                    ctx.out(unstagedText());
                }
                return 0;
            }
            const old = repo.headCommit();
            if (old) {
                repo.specialRefs.ORIG_HEAD = old;
            }
            const files = repo.filesOf(target);
            if (mode === 'hard') {
                const tracked = new Set([...repo.index.keys(), ...repo.filesOf(old).keys()]);
                for (const p of tracked) {
                    if (!files.has(p)) {
                        removeFile(sh, repo, p);
                    }
                }
                const work = workFiles(sh, repo);
                for (const [p, e] of files) {
                    const node = work.get(p);
                    if (!node || hashOfNode(node) !== e.hash || modeOf(node) !== e.mode) {
                        checkoutFile(sh, repo, p, e);
                    }
                }
            }
            if (mode !== 'soft') {
                repo.index = new Map([...files].map(([p, e]) => [p, {hash: e.hash, mode: e.mode}]));
                repo.merge = null;
                repo.sequencer = null;
            }
            if (target) {
                setHead(repo, target, `reset: moving to ${rev}`);
            }
            if (!quiet) {
                if (mode === 'hard') {
                    ctx.out(`HEAD is now at ${repo.short(target)} ${repo.objects.get(target).message.split('\n')[0]}\n`);
                } else if (mode !== 'soft') {
                    ctx.out(unstagedText());
                }
            }
            return 0;
        },

        restore(ctx, args, repo) {
            const sh = ctx.shell;
            let staged = false;
            let worktree = false;
            let source = null;
            const specs = [];
            for (let i = 0; i < args.length; i++) {
                const a = args[i];
                if (a === '--staged' || a === '-S') {
                    staged = true;
                } else if (a === '--worktree' || a === '-W') {
                    worktree = true;
                } else if (a === '-s' || a === '--source') {
                    source = args[++i];
                } else if (a.startsWith('--source=')) {
                    source = a.slice(9);
                } else if (a !== '--') {
                    specs.push(a);
                }
            }
            if (!specs.length) {
                throw fatal('you must specify path(s) to restore');
            }
            if (!worktree && !staged) {
                worktree = true;
            }
            let src = null;
            if (source !== null || staged) {
                const id = repo.resolve(source ?? 'HEAD');
                if (!id) {
                    throw fatal(`could not resolve ${source ?? 'HEAD'}`);
                }
                src = repo.filesOf(id);
            }
            const fromIndex = new Map([...repo.index].filter(([, e]) => !e.conflict));
            const plan = [];
            for (const s of specs) {
                const p = toRepoPath(sh, repo, s) ?? s;
                const known = new Set([...(src ? src.keys() : []), ...repo.index.keys()]);
                const matched = [...known].filter((k) => under(k, p));
                if (!matched.length) {
                    ctx.err(`error: pathspec '${s}' did not match any file(s) known to git\n`);
                    return 1;
                }
                plan.push(...matched);
            }
            for (const k of plan) {
                if (staged) {
                    const e = src.get(k);
                    if (e) {
                        repo.index.set(k, {hash: e.hash, mode: e.mode});
                    } else {
                        repo.index.delete(k);
                    }
                }
                if (worktree) {
                    const e = src ? src.get(k) : fromIndex.get(k);
                    if (e) {
                        checkoutFile(sh, repo, k, e);
                    } else if (src) {
                        removeFile(sh, repo, k);
                    }
                }
            }
            return 0;
        },

        revert(ctx, args, repo) {
            return pick(ctx, args, repo, 'revert');
        },

        'cherry-pick'(ctx, args, repo) {
            return pick(ctx, args, repo, 'cherry-pick');
        },

        tag(ctx, args, repo) {
            const sh = ctx.shell;
            let del = false;
            let list = false;
            let annotate = false;
            let force = false;
            let message = null;
            let lines = 0;
            const names = [];
            for (let i = 0; i < args.length; i++) {
                const a = args[i];
                if (a === '-d' || a === '--delete') {
                    del = true;
                } else if (a === '-l' || a === '--list') {
                    list = true;
                } else if (a === '-a' || a === '--annotate') {
                    annotate = true;
                } else if (a === '-f' || a === '--force') {
                    force = true;
                } else if (a === '-m' || a === '--message') {
                    message = (message === null ? '' : `${message}\n\n`) + (args[++i] ?? '');
                } else if (a.startsWith('-m') && a.length > 2) {
                    message = a.slice(2);
                } else if (/^-n\d*$/.test(a)) {
                    lines = Number(a.slice(2) || 1);
                    list = true;
                } else {
                    names.push(a);
                }
            }
            const tags = [...repo.refs.keys()].filter((r) => r.startsWith('refs/tags/')).map((r) => r.slice(10)).sort(compareBytes);
            if (del) {
                let code = 0;
                for (const n of names) {
                    const ref = `refs/tags/${n}`;
                    if (!repo.refs.has(ref)) {
                        ctx.err(`error: tag '${n}' not found.\n`);
                        code = 1;
                        continue;
                    }
                    ctx.out(`Deleted tag '${n}' (was ${repo.short(repo.refs.get(ref))})\n`);
                    repo.refs.delete(ref);
                }
                return code;
            }
            if (list || !names.length) {
                const re = names.length ? names.map((n) => globRegex([...n].map((c) => ({c, g: true})), false)) : null;
                const shown = tags.filter((t) => !re || re.some((r) => r.test(t)));
                if (!lines) {
                    ctx.out(shown.map((t) => `${t}\n`).join(''));
                    return 0;
                }
                // With -n<lines>: the first lines of the tag message, or of the commit message of a lightweight tag.
                ctx.out(shown.map((t) => {
                    const obj = repo.objects.get(repo.refs.get(`refs/tags/${t}`));
                    const text = (obj.type === 'tag' || obj.type === 'commit' ? obj.message : '').split('\n')
                        .filter((l, i, all) => i < all.length - 1 || l !== '').slice(0, lines);
                    return `${t.padEnd(15)} ${text.join('\n    ')}`.replace(/\s+$/, '') + '\n';
                }).join(''));
                return 0;
            }
            const name = names[0];
            if (!/^[^\s~^:?*[\\]+$/.test(name) || name.startsWith('-') || name.endsWith('.lock') || name.includes('..')) {
                throw fatal(`'${name}' is not a valid tag name.`);
            }
            if (repo.refs.has(`refs/tags/${name}`) && !force) {
                throw fatal(`tag '${name}' already exists`);
            }
            const target = repo.resolve(names[1] || 'HEAD');
            if (!target) {
                throw fatal(`Failed to resolve '${names[1] || 'HEAD'}' as a valid ref.`);
            }
            if (annotate || message !== null) {
                if (message === null) {
                    ctx.err(`shelllab: ${sh.t('msg_git_editor')}\n`);
                    return 1;
                }
                const id = repo.put({type: 'tag', object: target, objectType: 'commit', tag: name, tagger: person(sh, repo),
                    message: cleanup(message)});
                repo.refs.set(`refs/tags/${name}`, id);
            } else {
                repo.refs.set(`refs/tags/${name}`, target);
            }
            return 0;
        },

        mv(ctx, args, repo) {
            const sh = ctx.shell;
            const force = args.includes('-f') || args.includes('--force');
            const ops = args.filter((a) => !a.startsWith('-'));
            if (ops.length < 2) {
                ctx.err('usage: git mv [<options>] <source>... <destination>\n');
                return 129;
            }
            const destArg = ops.pop();
            const dest = toRepoPath(sh, repo, destArg);
            const destNode = sh.vfs.lookup(`${repo.root}/${dest}`, '/', true).node;
            const intoDir = destNode && destNode.type === 'dir';
            if (ops.length > 1 && !intoDir) {
                throw fatal(`destination '${destArg}' is not a directory`);
            }
            for (const s of ops) {
                const src = toRepoPath(sh, repo, s);
                const base = src.split('/').pop();
                let to = dest;
                if (intoDir) {
                    to = dest ? `${dest}/${base}` : base;
                }
                const shown = `source=${s}, destination=${intoDir ? `${destArg.replace(/\/$/, '')}/${base}` : destArg}`;
                if (!sh.vfs.exists(`${repo.root}/${src}`, '/', false)) {
                    throw fatal(`bad source, ${shown}`);
                }
                const entries = [...repo.index.keys()].filter((k) => under(k, src));
                if (!entries.length) {
                    throw fatal(`not under version control, ${shown}`);
                }
                if (sh.vfs.exists(`${repo.root}/${to}`, '/', false) && !force) {
                    throw fatal(`destination exists, ${shown}`);
                }
                sh.vfs.rename(`${repo.root}/${src}`, `${repo.root}/${to}`, '/');
                for (const k of entries) {
                    const e = repo.index.get(k);
                    repo.index.delete(k);
                    repo.index.set(to + k.slice(src.length), e);
                }
            }
            return 0;
        },

        rm(ctx, args, repo) {
            const sh = ctx.shell;
            const cached = args.includes('--cached');
            const recursive = args.includes('-r');
            const quiet = args.includes('-q') || args.includes('--quiet');
            const force = args.includes('-f') || args.includes('--force');
            const specs = args.filter((a) => !a.startsWith('-'));
            const head = repo.filesOf(repo.headCommit());
            const work = workFiles(sh, repo);
            const all = [];
            for (const s of specs) {
                const p = toRepoPath(sh, repo, s);
                const paths = [...repo.index.keys()].filter((k) => under(k, p ?? '\0'));
                if (!paths.length) {
                    throw fatal(`pathspec '${s}' did not match any files`);
                }
                if (paths.some((k) => k !== p) && !recursive) {
                    throw fatal(`not removing '${s}' recursively without -r`);
                }
                all.push(...paths);
            }
            if (!force) {
                const both = [];
                const stagedOnly = [];
                const local = [];
                for (const k of all) {
                    const e = repo.index.get(k);
                    if (e.conflict) {
                        continue;
                    }
                    const h = head.get(k);
                    const node = work.get(k);
                    const staged = !h || h.hash !== e.hash || h.mode !== e.mode;
                    const changed = node && (hashOfNode(node) !== e.hash || modeOf(node) !== e.mode);
                    if (staged && changed) {
                        both.push(k);
                    } else if (!cached && staged) {
                        stagedOnly.push(k);
                    } else if (!cached && changed) {
                        local.push(k);
                    }
                }
                const list = (paths) => paths.sort(compareBytes).map((k) => `    ${k}\n`).join('');
                let msg = '';
                if (both.length) {
                    const verb = both.length > 1 ? 's have' : ' has';
                    msg += `error: the following file${verb} staged content different from both the\n` +
                        `file and the HEAD:\n${list(both)}(use -f to force removal)\n`;
                }
                if (stagedOnly.length) {
                    msg += `error: the following file${stagedOnly.length > 1 ? 's have' : ' has'} changes staged in the index:\n` +
                        `${list(stagedOnly)}(use --cached to keep the file, or -f to force removal)\n`;
                }
                if (local.length) {
                    msg += `error: the following file${local.length > 1 ? 's have' : ' has'} local modifications:\n` +
                        `${list(local)}(use --cached to keep the file, or -f to force removal)\n`;
                }
                if (msg) {
                    ctx.err(msg);
                    return 1;
                }
            }
            for (const k of all.sort(compareBytes)) {
                repo.index.delete(k);
                if (!cached) {
                    removeFile(sh, repo, k);
                }
                if (!quiet) {
                    ctx.out(`rm '${k}'\n`);
                }
            }
            return 0;
        },

        'cat-file'(ctx, args, repo) {
            const flag = args.find((a) => a.startsWith('-'));
            const rev = args.find((a) => !a.startsWith('-'));
            const id = rev ? repo.resolveObject(rev) : null;
            if (!id) {
                if (flag === '-e') {
                    return 1;
                }
                throw fatal(`Not a valid object name ${rev}`);
            }
            const obj = repo.objects.get(id);
            if (flag === '-e') {
                return 0;
            }
            if (flag === '-t') {
                ctx.out(`${obj.type}\n`);
            } else if (flag === '-s') {
                ctx.out(`${new TextEncoder().encode(H.objectBody(obj)).length}\n`);
            } else if (obj.type === 'tree') {
                const fmt = (e) => `${e.mode.padStart(6, '0')} ${e.mode === '40000' ? 'tree' : 'blob'} ${e.hash}\t${e.name}\n`;
                ctx.out(obj.entries.map(fmt).join(''));
            } else {
                ctx.out(H.objectBody(obj));
            }
            return 0;
        },

        reflog(ctx, args, repo) {
            let max = Infinity;
            for (let i = 0; i < args.length; i++) {
                const a = args[i];
                if (a === '-n') {
                    max = Number(args[++i]);
                } else if (/^-n?\d+$/.test(a)) {
                    max = Number(a.replace(/^-n?/, ''));
                }
            }
            const list = repo.reflog.slice(0, max);
            ctx.out(list.map((e, i) => `${repo.short(e.id)} HEAD@{${i}}: ${e.message}\n`).join(''));
            return 0;
        },
    };

    /**
     * Revert and cherry-pick: apply the inverse or the change of one commit, with conflicts and the sequencer.
     *
     * @param {Object} ctx
     * @param {string[]} args
     * @param {Object} repo
     * @param {string} op revert or cherry-pick
     * @returns {number}
     */
    const pick = (ctx, args, repo, op) => {
        const sh = ctx.shell;
        const seq = repo.sequencer;
        const failed = op === 'revert' ? 'revert failed' : 'cherry-pick failed';
        if (args.includes('--abort') || args.includes('--quit') || args.includes('--skip')) {
            if (!seq || seq.op !== op) {
                throw new GitError(`error: no cherry-pick or revert in progress\nfatal: ${failed}\n`);
            }
            if (!args.includes('--quit')) {
                const files = repo.filesOf(args.includes('--abort') ? seq.head : repo.headCommit());
                for (const p of new Set([...repo.index.keys()])) {
                    if (!files.has(p)) {
                        removeFile(sh, repo, p);
                    }
                }
                for (const [p, e] of files) {
                    checkoutFile(sh, repo, p, e);
                }
                repo.index = new Map([...files].map(([p, e]) => [p, {hash: e.hash, mode: e.mode}]));
                if (args.includes('--abort') && seq.head) {
                    setHead(repo, seq.head);
                }
            }
            repo.sequencer = null;
            delete repo.specialRefs.REVERT_HEAD;
            delete repo.specialRefs.CHERRY_PICK_HEAD;
            return 0;
        }
        if (args.includes('--continue')) {
            if (!seq || seq.op !== op) {
                throw new GitError(`error: no cherry-pick or revert in progress\nfatal: ${failed}\n`);
            }
            if ([...repo.index.values()].some((e) => e.conflict)) {
                throw new GitError('error: Committing is not possible because you have unmerged files.\n' +
                    "hint: Fix them up in the work tree, and then use 'git add/rm <file>'\n" +
                    'hint: as appropriate to mark resolution and make a commit.\n' +
                    `fatal: ${failed}\n`);
            }
            const code = H.SUB.commit(ctx, [], repo);
            delete repo.specialRefs.REVERT_HEAD;
            delete repo.specialRefs.CHERRY_PICK_HEAD;
            return code;
        }
        if (seq) {
            throw new GitError(`error: ${seq.op === 'revert' ? 'revert' : 'cherry-pick'} is already in progress\n` +
                `hint: try "git ${seq.op} (--continue | --abort | --quit)"\nfatal: ${failed}\n`);
        }
        const noCommit = args.includes('-n') || args.includes('--no-commit');
        const revs = args.filter((a) => !a.startsWith('-'));
        if (!revs.length) {
            ctx.err(`usage: git ${op} [--[no-]edit] [-n] [-m <parent-number>] [-s] [-x] <commit>...\n`);
            return 129;
        }
        let code = 0;
        for (const rev of revs) {
            const target = repo.resolve(rev);
            if (!target) {
                throw fatal(`bad revision '${rev}'`);
            }
            const c = repo.objects.get(target);
            if (c.parents.length > 1) {
                throw new GitError(`error: commit ${target} is a merge but no -m option was given.\nfatal: ${failed}\n`);
            }
            const head = repo.headCommit();
            const ourFiles = repo.filesOf(head);
            const st = compare(sh, repo);
            if (st.staged.length && !noCommit) {
                throw new GitError(`error: your local changes would be overwritten by ${op}.\n` +
                    `hint: commit your changes or stash them to proceed.\nfatal: ${failed}\n`);
            }
            const subject = c.message.split('\n')[0];
            const short = repo.short(target);
            let baseFiles;
            let theirFiles;
            let labels;
            let message;
            if (op === 'revert') {
                baseFiles = repo.filesOf(target);
                theirFiles = repo.filesOf(c.parents[0] || null);
                labels = {ours: 'HEAD', theirs: `parent of ${short} (${subject})`};
                message = `Revert "${subject}"\n\nThis reverts commit ${target}.\n`;
            } else {
                baseFiles = repo.filesOf(c.parents[0] || null);
                theirFiles = repo.filesOf(target);
                labels = {ours: 'HEAD', theirs: `${short} (${subject})`};
                message = c.message;
            }
            checkInTheWay(sh, repo, baseFiles, theirFiles);
            const {result, conflicts, log} = mergeTrees(repo, baseFiles, ourFiles, theirFiles, labels);
            applyMerge(sh, repo, ourFiles, result, conflicts);
            ctx.out(log);
            const author = op === 'cherry-pick' ? c.author : null;
            if (conflicts.length) {
                repo.sequencer = {op, commit: target, message, head, author};
                repo.specialRefs[op === 'revert' ? 'REVERT_HEAD' : 'CHERRY_PICK_HEAD'] = target;
                const verb = op === 'revert' ? 'revert' : 'apply';
                ctx.err(`error: could not ${verb} ${short}... ${subject}\n` +
                    'hint: After resolving the conflicts, mark them with\n' +
                    'hint: "git add/rm <pathspec>", then run\n' +
                    `hint: "git ${op} --continue".\n` +
                    `hint: You can instead skip this commit with "git ${op} --skip".\n` +
                    `hint: To abort and get back to the state before "git ${op}",\n` +
                    `hint: run "git ${op} --abort".\n`);
                return 1;
            }
            if (noCommit) {
                continue;
            }
            const tree = H.writeIndexTree(repo);
            if (head && tree === repo.objects.get(head).tree) {
                ctx.out(H.longStatus(sh, repo, true).text);
                ctx.err(op === 'cherry-pick' ? 'The previous cherry-pick is now empty, possibly due to conflict resolution.\n' +
                    'If you wish to commit it anyway, use:\n\n    git commit --allow-empty\n\n' +
                    'Otherwise, please use \'git cherry-pick --skip\'\n' : '');
                code = 1;
                break;
            }
            const who = person(sh, repo);
            const id = repo.put({type: 'commit', tree, parents: head ? [head] : [], author: author || who, committer: who,
                message: cleanup(message)});
            setHead(repo, id, `${op}: ${c.message.split('\n')[0]}`);
            ctx.out(commitSummary(repo, id, {showDate: true}));
        }
        void relPath;
        return code;
    };

    return SUB;
};
