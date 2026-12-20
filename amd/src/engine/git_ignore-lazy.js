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
 * Ignore rules of git (.gitignore in every directory, .git/info/exclude, core.excludesFile), the scan of the work tree
 * for untracked and ignored paths, and the commands check-ignore, clean and describe.
 *
 * Output follows git 2.43 with LC_ALL=C.UTF-8.
 *
 * @module     filter_shelllab/engine/git_ignore-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {compareBytes, normalizePath} from './vfs-lazy';

/** Content git init writes to .git/info/exclude. */
export const DEFAULT_EXCLUDE = "# git ls-files --others --exclude-from=.git/info/exclude\n" +
    "# Lines that start with '#' are comments.\n" +
    '# For a project mostly in C, the following would be a good set of\n' +
    '# exclude patterns (uncomment them if you want to use them):\n' +
    '# *.[oa]\n' +
    '# *~\n';

const CLASSES = {
    alnum: 'a-zA-Z0-9', alpha: 'a-zA-Z', blank: ' \\t', digit: '0-9', lower: 'a-z', upper: 'A-Z', space: ' \\t\\n\\r\\f\\v',
    punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9a-fA-F',
};

const escapeRe = (c) => c.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

/**
 * Regular expression of a wildmatch pattern with WM_PATHNAME: * and ? do not match a slash, ** as a whole path
 * component matches any number of directories.
 *
 * @param {string} pat
 * @returns {RegExp}
 */
export const wildRegex = (pat) => {
    let re = '';
    let i = 0;
    while (i < pat.length) {
        const c = pat[i];
        if (c === '*') {
            let j = i;
            while (pat[j] === '*') {
                j++;
            }
            const whole = j - i >= 2 && (i === 0 || pat[i - 1] === '/') && (j === pat.length || pat[j] === '/');
            if (whole && j === pat.length) {
                re += '.*';
                i = j;
            } else if (whole) {
                re += '(?:.*/)?';
                i = j + 1;
            } else {
                re += '[^/]*';
                i = j;
            }
        } else if (c === '?') {
            re += '[^/]';
            i++;
        } else if (c === '[') {
            let j = i + 1;
            let neg = false;
            if (pat[j] === '!' || pat[j] === '^') {
                neg = true;
                j++;
            }
            let body = '';
            let first = true;
            let closed = false;
            while (j < pat.length) {
                const d = pat[j];
                if (d === ']' && !first) {
                    closed = true;
                    break;
                }
                first = false;
                const cls = d === '[' && pat[j + 1] === ':' ? /^\[:([a-z]+):\]/.exec(pat.slice(j)) : null;
                if (cls && CLASSES[cls[1]]) {
                    body += CLASSES[cls[1]];
                    j += cls[0].length;
                } else if (d === '\\' && j + 1 < pat.length) {
                    body += escapeRe(pat[j + 1]);
                    j += 2;
                } else if (d === '-' && body && pat[j + 1] !== ']' && j + 1 < pat.length) {
                    body += '-';
                    j++;
                } else {
                    body += escapeRe(d);
                    j++;
                }
            }
            if (!closed) {
                re += '\\[';
                i++;
            } else {
                re += neg ? `[^/${body}]` : `[${body}]`;
                i = j + 1;
            }
        } else if (c === '\\' && i + 1 < pat.length) {
            re += escapeRe(pat[i + 1]);
            i += 2;
        } else {
            re += escapeRe(c);
            i++;
        }
    }
    return new RegExp(`^${re}$`);
};

/**
 * Rules of one ignore file.
 *
 * @param {string} text
 * @param {string} base directory of the file relative to the root ('' for the root, info/exclude and excludesFile)
 * @param {string} source name shown by check-ignore -v
 * @returns {Array<Object>}
 */
export const parseIgnore = (text, base, source) => {
    const rules = [];
    text.split('\n').forEach((line, n) => {
        let raw = line.replace(/\r$/, '');
        while (raw.endsWith(' ') && !raw.endsWith('\\ ')) {
            raw = raw.slice(0, -1);
        }
        if (raw === '' || raw.startsWith('#')) {
            return;
        }
        let pat = raw;
        const negate = pat.startsWith('!');
        if (negate) {
            pat = pat.slice(1);
        }
        const dirOnly = pat.endsWith('/');
        pat = pat.replace(/\/+$/, '');
        const anchored = pat.includes('/');
        pat = pat.replace(/^\//, '');
        if (pat === '') {
            return;
        }
        rules.push({raw, negate, dirOnly, anchored, base, source, line: n + 1, re: wildRegex(pat)});
    });
    return rules;
};

/** The ignore rules of one repository, read from the work tree when needed. */
export class Ignore {
    /**
     * @param {Object} shell
     * @param {Object} repo
     */
    constructor(shell, repo) {
        this.shell = shell;
        this.repo = repo;
        this.dirs = new Map();
        const top = repo.root === '/' ? '' : repo.root;
        this.global = [];
        const exclude = this.read(`${top}/.git/info/exclude`);
        if (exclude !== null) {
            this.global.push(parseIgnore(exclude, '', '.git/info/exclude'));
        }
        const key = Object.keys(repo.config).find((k) => k.toLowerCase() === 'core.excludesfile');
        const home = shell.env?.HOME || '/';
        let file = key ? repo.config[key] : `${shell.env?.XDG_CONFIG_HOME || `${home}/.config`}/git/ignore`;
        if (file.startsWith('~/')) {
            file = `${home}${file.slice(1)}`;
        }
        const global = this.read(normalizePath(file, repo.root));
        if (global !== null) {
            this.global.push(parseIgnore(global, '', file));
        }
    }

    /**
     * Content of a regular file or null.
     *
     * @param {string} path absolute
     * @returns {string|null}
     */
    read(path) {
        try {
            const node = this.shell.vfs.lookup(path, '/', true).node;
            return node && node.type === 'file' ? node.content : null;
        } catch (e) {
            return null;
        }
    }

    /**
     * Rules of the .gitignore in a directory.
     *
     * @param {string} dir relative to the root
     * @returns {Array<Object>}
     */
    rulesOf(dir) {
        if (!this.dirs.has(dir)) {
            const top = this.repo.root === '/' ? '' : this.repo.root;
            const text = this.read(`${top}/${dir ? `${dir}/` : ''}.gitignore`);
            const source = dir ? `${dir}/.gitignore` : '.gitignore';
            this.dirs.set(dir, text === null ? [] : parseIgnore(text, dir, source));
        }
        return this.dirs.get(dir);
    }

    /**
     * The rule that decides a path by itself (without its parent directories), or null.
     *
     * @param {string} path relative to the root
     * @param {boolean} isDir
     * @returns {Object|null}
     */
    match(path, isDir) {
        const parts = path.split('/');
        const sources = [];
        for (let n = parts.length - 1; n >= 0; n--) {
            sources.push(this.rulesOf(parts.slice(0, n).join('/')));
        }
        sources.push(...this.global);
        const name = parts[parts.length - 1];
        for (const rules of sources) {
            for (let i = rules.length - 1; i >= 0; i--) {
                const r = rules[i];
                if (r.dirOnly && !isDir) {
                    continue;
                }
                if (r.base && !path.startsWith(`${r.base}/`)) {
                    continue;
                }
                const rel = r.base ? path.slice(r.base.length + 1) : path;
                if (r.re.test(r.anchored ? rel : name)) {
                    return r;
                }
            }
        }
        return null;
    }

    /**
     * The rule check-ignore reports: an excluding rule of a parent directory, else the rule of the path.
     *
     * @param {string} path relative to the root
     * @param {boolean} isDir
     * @returns {Object|null}
     */
    explain(path, isDir) {
        const parts = path.split('/');
        for (let n = 1; n < parts.length; n++) {
            const m = this.match(parts.slice(0, n).join('/'), true);
            if (m && !m.negate) {
                return m;
            }
        }
        return this.match(path, isDir);
    }

    /**
     * Whether a path is ignored, also because of a parent directory.
     *
     * @param {string} path relative to the root
     * @param {boolean} isDir
     * @returns {boolean}
     */
    ignored(path, isDir) {
        const m = this.explain(path, isDir);
        return !!m && !m.negate;
    }
}

/**
 * Untracked and ignored paths of the work tree, as git status shows them: a directory without tracked files is shown
 * once as "dir/" (untracked when it has an untracked file, else ignored when it has an ignored one).
 *
 * @param {Object} shell
 * @param {Object} repo
 * @param {Ignore|null} ign null = no ignore rules (git clean -x)
 * @returns {{untracked: string[], ignored: string[], mixed: Set<string>}} mixed: untracked directories that also hold
 *     ignored paths
 */
export const scanWork = (shell, repo, ign) => {
    const vfs = shell.vfs;
    const tracked = new Set(repo.index.keys());
    const trackedDirs = new Set();
    for (const p of tracked) {
        const parts = p.split('/');
        for (let n = 1; n < parts.length; n++) {
            trackedDirs.add(parts.slice(0, n).join('/'));
        }
    }
    const mixed = new Set();
    const hasFiles = (node) => [...vfs.entries(node)].some(([, c]) => c.type !== 'dir' || hasFiles(c));
    const walk = (node, rel, inIgnored) => {
        const u = [];
        const i = [];
        const names = [...vfs.entries(node)].sort((a, b) => compareBytes(a[0], b[0]));
        for (const [name, child] of names) {
            if (rel === '' && name === '.git') {
                continue;
            }
            const path = rel + name;
            if (child.type === 'dir') {
                const ignoredDir = inIgnored || (!!ign && ign.ignored(path, true));
                if (trackedDirs.has(path)) {
                    const r = walk(child, `${path}/`, ignoredDir);
                    u.push(...r.u);
                    i.push(...r.i);
                } else if (ignoredDir) {
                    i.push(...(hasFiles(child) ? [`${path}/`] : []));
                } else {
                    // A directory without tracked files: shown once, untracked if it has an untracked file.
                    const r = walk(child, `${path}/`, false);
                    if (r.u.length) {
                        u.push(`${path}/`);
                        i.push(...r.i);
                    } else if (r.i.length) {
                        i.push(`${path}/`);
                    }
                    if (r.u.length && r.i.length) {
                        mixed.add(`${path}/`);
                    }
                }
            } else if (!tracked.has(path)) {
                (inIgnored || (!!ign && ign.ignored(path, false)) ? i : u).push(path);
            }
        }
        return {u, i};
    };
    const root = vfs.get(repo.root, '/');
    const r = walk(root, '', false);
    return {untracked: r.u.sort(compareBytes), ignored: r.i.sort(compareBytes), mixed};
};

/**
 * The untracked paths inside an untracked directory that also holds ignored paths (what git clean -d removes there).
 *
 * @param {Object} shell
 * @param {Object} repo
 * @param {Ignore} ign
 * @param {string} dir "dir/" relative to the root
 * @returns {string[]}
 */
const expandMixed = (shell, repo, ign, dir) => {
    const vfs = shell.vfs;
    const out = [];
    const visit = (rel) => {
        const node = vfs.get(`${repo.root === '/' ? '' : repo.root}/${rel}`, '/');
        for (const [name, child] of [...vfs.entries(node)].sort((a, b) => compareBytes(a[0], b[0]))) {
            const path = rel + name;
            if (child.type === 'dir') {
                if (ign.ignored(path, true)) {
                    continue;
                }
                const sub = scanSub(shell, repo, ign, `${path}/`);
                if (sub.u && !sub.i) {
                    out.push(`${path}/`);
                } else if (sub.u) {
                    visit(`${path}/`);
                }
            } else if (!ign.ignored(path, false)) {
                out.push(path);
            }
        }
    };
    visit(dir);
    return out;
};

/**
 * Whether an untracked directory holds untracked and ignored files.
 *
 * @param {Object} shell
 * @param {Object} repo
 * @param {Ignore} ign
 * @param {string} dir "dir/"
 * @returns {{u: boolean, i: boolean}}
 */
const scanSub = (shell, repo, ign, dir) => {
    const vfs = shell.vfs;
    const res = {u: false, i: false};
    const visit = (rel) => {
        const node = vfs.get(`${repo.root === '/' ? '' : repo.root}/${rel}`, '/');
        for (const [name, child] of vfs.entries(node)) {
            const path = rel + name;
            if (child.type === 'dir') {
                if (ign.ignored(path, true)) {
                    res.i = true;
                } else {
                    visit(`${path}/`);
                }
            } else if (ign.ignored(path, false)) {
                res.i = true;
            } else {
                res.u = true;
            }
        }
    };
    visit(dir);
    return res;
};

/**
 * Every untracked file of the work tree, also inside untracked directories (git ls-files -o).
 *
 * @param {Object} shell
 * @param {Object} repo
 * @returns {string[]}
 */
const untrackedFiles = (shell, repo) => {
    const vfs = shell.vfs;
    const top = repo.root === '/' ? '' : repo.root;
    const out = [];
    const visit = (rel) => {
        for (const [name, child] of vfs.entries(vfs.get(`${top}/${rel}`, '/'))) {
            const path = rel + name;
            if (rel === '' && name === '.git') {
                continue;
            }
            if (child.type === 'dir') {
                visit(`${path}/`);
            } else if (!repo.index.has(path)) {
                out.push(path);
            }
        }
    };
    visit('');
    return out;
};

/**
 * A path as git status --short prints it: in double quotes with C escapes when it has a space, a quote, a backslash,
 * a control character or a byte above 0x7f.
 *
 * @param {string} p
 * @returns {string}
 */
export const quotePath = (p) => {
    // eslint-disable-next-line no-control-regex
    if (!/[\s"\\\u0000-\u001f\u007f-￿]/.test(p)) {
        return p;
    }
    const named = {'\x07': '\\a', '\b': '\\b', '\t': '\\t', '\n': '\\n', '\v': '\\v', '\f': '\\f', '\r': '\\r', '"': '\\"',
        '\\': '\\\\'};
    let out = '';
    for (const ch of p) {
        if (named[ch]) {
            out += named[ch];
        } else if (ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f) {
            out += `\\${ch.charCodeAt(0).toString(8).padStart(3, '0')}`;
        } else if (ch.codePointAt(0) > 0x7f) {
            for (const b of new TextEncoder().encode(ch)) {
                out += `\\${b.toString(8).padStart(3, '0')}`;
            }
        } else {
            out += ch;
        }
    }
    return `"${out}"`;
};

/**
 * The commands check-ignore, clean and describe.
 *
 * @param {Object} H helpers of the git engine
 * @returns {Object}
 */
export const ignoreCommands = (H) => {
    const {fatal, toRepoPath, relPath, under, compare} = H;

    /**
     * Split combined short options (-fdx) and keep long ones.
     *
     * @param {string[]} args
     * @returns {string[]}
     */
    const splitFlags = (args) => args.flatMap((a) => (/^-[a-zA-Z]{2,}$/.test(a) ? [...a.slice(1)].map((c) => `-${c}`) : [a]));

    /**
     * Remove a file or a directory with everything in it.
     *
     * @param {Object} vfs
     * @param {string} path absolute
     */
    const removeTree = (vfs, path) => {
        const node = vfs.lookup(path, '/', false).node;
        if (!node) {
            return;
        }
        if (node.type === 'dir') {
            for (const [name] of [...vfs.entries(node)]) {
                removeTree(vfs, `${path}/${name}`);
            }
            vfs.rmdir(path, '/');
        } else {
            vfs.unlink(path, '/');
        }
    };

    return {
        'ls-files'(ctx, args, repo) {
            const sh = ctx.shell;
            const flags = splitFlags(args.filter((a) => a.startsWith('-')));
            const has = (...f) => f.some((x) => flags.includes(x));
            const others = has('-o', '--others');
            const ignoredOnly = has('-i', '--ignored');
            const standard = has('--exclude-standard');
            if (ignoredOnly && !standard) {
                throw fatal('ls-files -i must be used with either -o or -c, and with --exclude-standard or other exclude ' +
                    'options');
            }
            const specs = args.filter((a) => !a.startsWith('-')).map((s) => toRepoPath(sh, repo, s));
            const here = toRepoPath(sh, repo, '.') ?? '';
            const ign = new Ignore(sh, repo);
            let paths;
            if (others) {
                paths = untrackedFiles(sh, repo);
                if (standard) {
                    paths = paths.filter((p) => ign.ignored(p, false) === ignoredOnly);
                }
            } else {
                paths = [...repo.index.keys()];
                if (ignoredOnly) {
                    paths = paths.filter((p) => ign.ignored(p, false));
                }
            }
            const scope = specs.length ? specs : [here];
            const out = paths.filter((p) => scope.some((s) => s !== null && under(p, s))).sort(compareBytes)
                .map((p) => `${relPath(repo, sh.cwd, p)}\n`).join('');
            ctx.out(out);
            return 0;
        },

        'check-ignore'(ctx, args, repo) {
            const sh = ctx.shell;
            const flags = splitFlags(args.filter((a) => a.startsWith('-')));
            const verbose = flags.includes('-v') || flags.includes('--verbose');
            const nonMatching = flags.includes('-n') || flags.includes('--non-matching');
            const quiet = flags.includes('-q') || flags.includes('--quiet');
            const noIndex = flags.includes('--no-index');
            const paths = args.filter((a) => !a.startsWith('-'));
            if (!paths.length) {
                throw fatal('no path specified');
            }
            if (quiet && verbose) {
                throw fatal('cannot have both --quiet and --verbose');
            }
            if (nonMatching && !verbose) {
                throw fatal('--non-matching is only valid with --verbose');
            }
            const ign = new Ignore(sh, repo);
            let out = '';
            let found = 0;
            for (const a of paths) {
                const p = toRepoPath(sh, repo, a);
                if (p === null) {
                    throw fatal(`${a}: '${a}' is outside repository at '${repo.root}'`);
                }
                const node = sh.vfs.lookup(`${repo.root === '/' ? '' : repo.root}/${p}`, '/', false).node;
                const m = !noIndex && repo.index.has(p) ? null : ign.explain(p, !!node && node.type === 'dir');
                if (m && !m.negate) {
                    found++;
                }
                if (verbose && m) {
                    out += `${m.source}:${m.line}:${m.raw}\t${a}\n`;
                } else if (verbose && nonMatching) {
                    out += `::\t${a}\n`;
                } else if (m && !m.negate) {
                    out += `${a}\n`;
                }
            }
            if (!quiet) {
                ctx.out(out);
            }
            return found ? 0 : 1;
        },

        clean(ctx, args, repo) {
            const sh = ctx.shell;
            const flags = splitFlags(args.filter((a) => a.startsWith('-')));
            const has = (...f) => f.some((x) => flags.includes(x));
            const dry = has('-n', '--dry-run');
            const force = has('-f', '--force');
            const quiet = has('-q', '--quiet');
            const onlyIgnored = has('-X');
            const noIgnore = has('-x');
            const specs = args.filter((a) => !a.startsWith('-')).map((s) => {
                const p = toRepoPath(sh, repo, s);
                if (p === null) {
                    throw fatal(`${s}: '${s}' is outside repository at '${repo.root}'`);
                }
                return p;
            });
            const dirs = has('-d') || specs.length > 0;
            if (!dry && !force) {
                throw fatal('clean.requireForce defaults to true and neither -i, -n, nor -f given; refusing to clean');
            }
            if (onlyIgnored && noIgnore) {
                throw fatal('-x and -X cannot be used together');
            }
            const ign = new Ignore(sh, repo);
            const scan = scanWork(sh, repo, noIgnore ? null : ign);
            let entries = onlyIgnored ? scan.ignored : scan.untracked;
            if (dirs && !onlyIgnored && !noIgnore) {
                entries = entries.flatMap((e) => (scan.mixed.has(e) ? expandMixed(sh, repo, ign, e) : [e]));
            }
            if (!dirs) {
                entries = entries.filter((e) => !e.endsWith('/'));
            }
            if (specs.length) {
                entries = entries.filter((e) => specs.some((s) => under(e.replace(/\/$/, ''), s)));
            }
            const top = repo.root === '/' ? '' : repo.root;
            let out = '';
            for (const e of entries.sort(compareBytes)) {
                out += `${dry ? 'Would remove' : 'Removing'} ${relPath(repo, sh.cwd, e)}\n`;
                if (!dry) {
                    removeTree(sh.vfs, `${top}/${e.replace(/\/$/, '')}`);
                }
            }
            if (!quiet) {
                ctx.out(out);
            }
            return 0;
        },

        describe(ctx, args, repo) {
            const sh = ctx.shell;
            let tags = false;
            let long = false;
            let always = false;
            let exact = false;
            let abbrev = null;
            let dirty = null;
            const match = [];
            const revs = [];
            for (let i = 0; i < args.length; i++) {
                const a = args[i];
                if (a === '--tags') {
                    tags = true;
                } else if (a === '--long') {
                    long = true;
                } else if (a === '--always') {
                    always = true;
                } else if (a === '--exact-match') {
                    exact = true;
                } else if (a.startsWith('--abbrev=')) {
                    abbrev = Number(a.slice(9));
                } else if (a === '--dirty' || a.startsWith('--dirty=')) {
                    dirty = a === '--dirty' ? '-dirty' : a.slice(8);
                } else if (a === '--match') {
                    match.push(args[++i] ?? '');
                } else if (a.startsWith('--match=')) {
                    match.push(a.slice(8));
                } else {
                    revs.push(a);
                }
            }
            if (dirty !== null && revs.length) {
                throw fatal('option \'--dirty\' and commit-ishes cannot be used together');
            }
            const res = [];
            for (const rev of revs.length ? revs : ['HEAD']) {
                const target = repo.peel(repo.resolve(rev));
                if (!target || repo.objects.get(target)?.type !== 'commit') {
                    throw fatal(`Not a valid object name ${rev}`);
                }
                const short = (id) => {
                    if (abbrev === null) {
                        return repo.short(id);
                    }
                    return id.slice(0, Math.max(4, abbrev));
                };
                const globs = match.map((m) => wildRegex(m.replace(/\//g, '\\/')));
                const all = [...repo.refs.keys()].filter((r) => r.startsWith('refs/tags/')).map((r) => {
                    const obj = repo.objects.get(repo.refs.get(r));
                    return {name: r.slice(10), annotated: obj.type === 'tag', commit: repo.peel(repo.refs.get(r)),
                        date: obj.type === 'tag' ? obj.tagger.time : 0};
                }).filter((t) => !globs.length || globs.some((g) => g.test(t.name)));
                const usable = all.filter((t) => tags || t.annotated);
                const reach = repo.ancestors(target);
                let best = null;
                for (const t of usable) {
                    if (!reach.has(t.commit)) {
                        continue;
                    }
                    const below = repo.ancestors(t.commit);
                    const depth = [...reach].filter((c) => !below.has(c)).length;
                    const better = !best || depth < best.depth || (depth === best.depth &&
                        (t.annotated && !best.annotated || (t.annotated === best.annotated && t.date > best.date)));
                    if (better) {
                        best = Object.assign({depth}, t);
                    }
                }
                if (exact && (!best || best.depth > 0)) {
                    throw fatal(`no tag exactly matches '${target}'`);
                }
                let text;
                if (best) {
                    text = best.depth === 0 && !long || abbrev === 0 ? best.name
                        : `${best.name}-${best.depth}-g${short(target)}`;
                } else if (always) {
                    text = short(target);
                } else if (!all.length) {
                    throw fatal('No names found, cannot describe anything.');
                } else if (!usable.length) {
                    throw fatal(`No annotated tags can describe '${target}'.\nHowever, there were unannotated tags: try --tags.`);
                } else {
                    throw fatal(`No tags can describe '${target}'.\nTry --always, or create some tags.`);
                }
                if (dirty !== null) {
                    const st = compare(sh, repo);
                    if (st.staged.length || st.unstaged.length || st.unmerged.length) {
                        text += dirty;
                    }
                }
                res.push(`${text}\n`);
            }
            ctx.out(res.join(''));
            return 0;
        },
    };
};
