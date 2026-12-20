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
 * The rules of /etc/sudoers: parsing and "may this user run this command". No password is ever asked: a rule without
 * NOPASSWD allows the command too. qtype_shelllab\local\sudoers is the PHP twin of this module.
 *
 * Supported: user specifications, the four kinds of aliases, %group, negation, runas lists, tags, paths with
 * wildcards, directories, arguments and "". Defaults lines are accepted and only listed.
 *
 * @module     filter_shelllab/engine/sudoers-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

export const SUDOERS = '/etc/sudoers';
export const SUDOERS_DIR = '/etc/sudoers.d';

const ALIAS_KINDS = ['User_Alias', 'Runas_Alias', 'Host_Alias', 'Cmnd_Alias'];
const ALIAS_NAME = /^[A-Z][A-Z0-9_]*$/;
const TAGS = ['NOPASSWD', 'PASSWD', 'NOEXEC', 'EXEC', 'SETENV', 'NOSETENV', 'LOG_INPUT', 'NOLOG_INPUT', 'LOG_OUTPUT',
    'NOLOG_OUTPUT', 'FOLLOW', 'NOFOLLOW', 'MAIL', 'NOMAIL'];
/** Directories in which the built-in commands of the machine may be named. */
const BIN_DIRS = ['/bin', '/sbin', '/usr/bin', '/usr/sbin'];
const MAX_ALIAS_DEPTH = 8;

class SyntaxProblem extends Error {
    constructor(message, token) {
        super(message);
        this.token = token;
    }
}

/**
 * Split a line into words and the punctuation = , ( ) : !; a backslash keeps the next character in the word.
 *
 * @param {string} line
 * @returns {Array<{text: string, at: number, punct: boolean}>}
 */
const tokenize = (line) => {
    const tokens = [];
    let i = 0;
    while (i < line.length) {
        const c = line[i];
        if (/\s/.test(c)) {
            i++;
            continue;
        }
        if (c === '#' && !/\d/.test(line[i + 1] || '')) {
            break;
        }
        if ('=,():!'.includes(c)) {
            tokens.push({text: c, at: i, punct: true});
            i++;
            continue;
        }
        const at = i;
        let text = '';
        while (i < line.length && !/\s/.test(line[i]) && !'=,():!'.includes(line[i])) {
            if (line[i] === '\\' && i + 1 < line.length) {
                i++;
            }
            text += line[i++];
        }
        tokens.push({text, at, punct: false});
    }
    return tokens;
};

/**
 * A reader of the tokens of one line.
 *
 * @param {string} line
 * @returns {Object}
 */
const reader = (line) => {
    const tokens = tokenize(line);
    let i = 0;
    const end = {text: '', at: line.length, punct: true};
    const peek = (offset = 0) => tokens[i + offset] || end;
    const next = () => {
        const t = peek();
        i++;
        return t;
    };
    const is = (text) => peek().punct && peek().text === text;
    const accept = (text) => {
        if (is(text)) {
            i++;
            return true;
        }
        return false;
    };
    const fail = (message = 'syntax error', token = peek()) => {
        throw new SyntaxProblem(message, token);
    };
    const expect = (text) => {
        if (!accept(text)) {
            fail();
        }
    };
    const word = () => (peek().punct ? fail() : next().text);
    return {peek, next, is, accept, expect, word, fail, done: () => i >= tokens.length};
};

/**
 * A comma separated list of names, each possibly negated.
 *
 * @param {Object} r reader
 * @returns {Array<{name: string, not: boolean}>}
 */
const nameList = (r) => {
    const list = [];
    do {
        let not = false;
        while (r.accept('!')) {
            not = !not;
        }
        list.push({name: r.word(), not});
    } while (r.accept(','));
    return list;
};

/**
 * One command of a command list: ALL, an alias, or a path with its arguments.
 *
 * @param {Object} r reader
 * @returns {{name: string, not: boolean, args: string|null}}
 */
const command = (r) => {
    let not = false;
    while (r.accept('!')) {
        not = !not;
    }
    const first = r.peek();
    const name = r.word();
    if (name !== 'ALL' && name !== 'sudoedit' && !ALIAS_NAME.test(name) && !name.startsWith('/')) {
        r.fail('expected a fully-qualified path name', first);
    }
    const args = [];
    // Arguments may hold = ( ) and !; a comma ends them, and a colon starts the next host list.
    while (name.startsWith('/') && !r.done() && !r.is(',') && !r.is(':')) {
        const t = r.next();
        const glued = args.length && (t.punct || args[args.length - 1].end === t.at);
        if (glued) {
            args[args.length - 1].text += t.text;
            args[args.length - 1].end = t.at + t.text.length;
        } else {
            args.push({text: t.text, end: t.at + t.text.length});
        }
    }
    return {name, not, args: args.length ? args.map((a) => a.text).join(' ') : null};
};

/**
 * The command specifications after the "=" of a user specification.
 *
 * @param {Object} r reader
 * @returns {Object[]}
 */
const commandList = (r) => {
    const list = [];
    let runas = null;
    let tags = {};
    do {
        if (r.accept('(')) {
            runas = {users: [], groups: []};
            if (!r.is(':') && !r.is(')')) {
                runas.users = nameList(r);
            }
            if (r.accept(':') && !r.is(')')) {
                runas.groups = nameList(r);
            }
            r.expect(')');
        }
        while (TAGS.includes(r.peek().text) && r.peek(1).text === ':') {
            const tag = r.next().text;
            r.next();
            if (tag === 'NOPASSWD' || tag === 'PASSWD') {
                tags = Object.assign({}, tags, {passwd: tag});
            }
        }
        list.push(Object.assign(command(r), {runas, passwd: tags.passwd || null}));
    } while (r.accept(','));
    return list;
};

/**
 * Parse one logical line into the policy.
 *
 * @param {string} line
 * @param {Object} policy
 */
const parseLine = (line, policy) => {
    const trimmed = line.trim();
    if (/^Defaults([@:!>\s]|$)/.test(trimmed)) {
        if (/^Defaults\s/.test(trimmed)) {
            policy.defaults.push(trimmed.slice(8).trim());
        }
        return;
    }
    const r = reader(line);
    if (r.done()) {
        return;
    }
    if (ALIAS_KINDS.includes(r.peek().text)) {
        const kind = r.next().text;
        const found = [];
        do {
            const token = r.peek();
            const name = r.word();
            if (!ALIAS_NAME.test(name) || name === 'ALL') {
                r.fail('syntax error', token);
            }
            r.expect('=');
            const list = [];
            if (kind === 'Cmnd_Alias') {
                do {
                    list.push(command(r));
                } while (r.accept(','));
            } else {
                list.push(...nameList(r));
            }
            found.push([name, list]);
        } while (r.accept(':'));
        if (!r.done()) {
            r.fail();
        }
        for (const [name, list] of found) {
            policy.aliases[kind][name] = list;
        }
        return;
    }
    const users = nameList(r);
    const specs = [];
    do {
        const hosts = nameList(r);
        r.expect('=');
        specs.push({users, hosts, commands: commandList(r)});
    } while (r.accept(':'));
    if (!r.done()) {
        r.fail();
    }
    policy.rules.push(...specs);
};

/**
 * An empty policy.
 *
 * @returns {Object}
 */
const emptyPolicy = () => ({
    defaults: [], rules: [], errors: [],
    aliases: {'User_Alias': {}, 'Runas_Alias': {}, 'Host_Alias': {}, 'Cmnd_Alias': {}},
});

/**
 * Add the rules of one file to a policy. Lines with errors are reported and left out.
 *
 * @param {string} text
 * @param {string} path name in error messages
 * @param {Object} policy
 * @param {Function} include called for @includedir and @include with (kind, path)
 */
const parseInto = (text, path, policy, include) => {
    const lines = String(text).split('\n');
    for (let i = 0; i < lines.length; i++) {
        const number = i + 1;
        let line = lines[i];
        while (/(^|[^\\])(\\\\)*\\$/.test(line) && i + 1 < lines.length) {
            line = line.slice(0, -1) + lines[++i];
        }
        const directive = /^\s*[#@](includedir|include)\s+(\S+)\s*$/.exec(line);
        if (directive) {
            include(directive[1], directive[2]);
            continue;
        }
        try {
            parseLine(line, policy);
        } catch (e) {
            if (!(e instanceof SyntaxProblem)) {
                throw e;
            }
            const {at, text: token} = e.token;
            policy.errors.push({path, line: number, column: at + 1, message: e.message, source: line,
                width: Math.max(token.length, 1)});
        }
    }
};

/**
 * The text of a syntax error, as sudo and visudo print it.
 *
 * @param {Object} error entry of policy.errors
 * @returns {string}
 */
export const errorText = (error) => `${error.path}:${error.line}:${error.column}: ${error.message}\n${error.source}\n` +
    `${error.source.slice(0, error.column - 1).replace(/[^\t]/g, ' ')}^${'~'.repeat(error.width - 1)}\n`;

/**
 * Parse the text of one sudoers file.
 *
 * @param {string} text
 * @param {string} [path]
 * @returns {Object} policy
 */
export const parseSudoers = (text, path = SUDOERS) => {
    const policy = emptyPolicy();
    // Include directives are left out.
    parseInto(text, path, policy, () => null);
    return policy;
};

/**
 * Is a file of the include directory read? Names with a dot or ending in ~ are skipped.
 *
 * @param {string} name
 * @returns {boolean}
 */
export const isIncluded = (name) => !name.includes('.') && !name.endsWith('~');

/**
 * The whole policy of a machine.
 *
 * @param {Object} fs {read: (path) => string|null, list: (directory) => string[]}
 * @returns {Object} policy with the list "files" of the files read
 */
export const loadPolicy = (fs) => {
    const policy = emptyPolicy();
    policy.files = [];
    const load = (path) => {
        const text = policy.files.includes(path) ? null : fs.read(path);
        if (text === null) {
            return;
        }
        policy.files.push(path);
        parseInto(text, path, policy, (kind, target) => {
            if (kind === 'include') {
                load(target);
                return;
            }
            const dir = target.replace(/\/+$/, '');
            for (const name of fs.list(dir).filter(isIncluded).sort()) {
                load(`${dir}/${name}`);
            }
        });
    };
    load(SUDOERS);
    return policy;
};

/**
 * Does a pattern with * ? and [...] match? In paths the wildcards do not match "/".
 *
 * @param {string} pattern
 * @param {string} text
 * @param {boolean} path
 * @returns {boolean}
 */
const wildcard = (pattern, text, path) => {
    const any = path ? '[^/]' : '[\\s\\S]';
    let source = '';
    for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i];
        const close = c === '[' ? pattern.indexOf(']', i + 2) : -1;
        if (c === '*') {
            source += `${any}*`;
        } else if (c === '?') {
            source += any;
        } else if (close > 0) {
            source += `[${pattern.slice(i + 1, close).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`;
            i = close;
        } else {
            source += c.replace(/[.+^${}()|[\]\\]/, '\\$&');
        }
    }
    try {
        return new RegExp(`^${source}$`).test(text);
    } catch (e) {
        return false;
    }
};

/**
 * Walk a name list with its aliases; the last matching entry decides.
 *
 * @param {Object[]} list
 * @param {Object} aliases of this kind
 * @param {Function} test (name) => boolean
 * @param {number} [depth]
 * @returns {boolean|null} null when nothing matches
 */
const matchList = (list, aliases, test, depth = 0) => {
    let result = null;
    for (const item of list) {
        let hit = null;
        if (item.name === 'ALL') {
            hit = true;
        } else if (aliases[item.name]) {
            hit = depth < MAX_ALIAS_DEPTH ? matchList(aliases[item.name], aliases, test, depth + 1) : null;
        } else if (test(item.name)) {
            hit = true;
        }
        if (hit !== null) {
            result = item.not ? !hit : hit;
        }
    }
    return result;
};

const userTest = (who) => (name) => (name.startsWith('%') ? who.groups.includes(name.slice(1)) : name === who.user);

/**
 * The rules that concern a user on a host.
 *
 * @param {Object} policy
 * @param {Object} who {user, groups, host}
 * @returns {Object[]}
 */
export const rulesFor = (policy, who) => policy.rules.filter((rule) =>
    matchList(rule.users, policy.aliases.User_Alias, userTest(who)) === true &&
    matchList(rule.hosts, policy.aliases.Host_Alias, (name) => name === who.host) === true);

/**
 * Does a command of a rule describe the requested one?
 *
 * @param {Object} spec
 * @param {Object} request {path, args: string[], builtin: boolean}
 * @returns {boolean}
 */
const commandMatches = (spec, request) => {
    const slash = request.path.lastIndexOf('/');
    const base = request.path.slice(slash + 1);
    // A built-in command has no file: any of the usual directories names it.
    const paths = request.builtin ? BIN_DIRS.map((dir) => `${dir}/${base}`) : [request.path];
    if (spec.name.endsWith('/')) {
        return paths.some((p) => p.slice(0, p.lastIndexOf('/') + 1) === spec.name);
    }
    if (!paths.some((p) => wildcard(spec.name, p, true))) {
        return false;
    }
    if (spec.args === null) {
        return true;
    }
    return spec.args === '""' ? request.args.length === 0 : wildcard(spec.args, request.args.join(' '), false);
};

/**
 * May the commands of a specification run as a user?
 *
 * @param {Object} policy
 * @param {Object|null} runas
 * @param {Object} who the invoking user
 * @param {string} target
 * @returns {boolean}
 */
const runasMatches = (policy, runas, who, target) => {
    if (runas === null) {
        return target === 'root';
    }
    if (!runas.users.length) {
        return target === who.user;
    }
    return matchList(runas.users, policy.aliases.Runas_Alias, (name) => name === target) === true;
};

/**
 * May a user run a command? The last matching command of the rules decides.
 *
 * @param {Object} policy
 * @param {Object} who {user, groups, host}
 * @param {Object} request {runas, path, args: string[], builtin: boolean}
 * @returns {{listed: boolean, allowed: boolean}} listed: the user has any rule on this host
 */
export const decide = (policy, who, request) => {
    const rules = rulesFor(policy, who);
    let allowed = false;
    const walk = (spec, not, depth) => {
        const alias = spec.name === 'ALL' ? null : policy.aliases.Cmnd_Alias[spec.name];
        const negated = not !== spec.not;
        if (alias) {
            if (depth < MAX_ALIAS_DEPTH) {
                alias.forEach((inner) => walk(inner, negated, depth + 1));
            }
        } else if (spec.name === 'ALL' || commandMatches(spec, request)) {
            allowed = !negated;
        }
    };
    for (const rule of rules) {
        for (const spec of rule.commands) {
            if (runasMatches(policy, spec.runas, who, request.runas)) {
                walk(spec, false, 0);
            }
        }
    }
    return {listed: rules.length > 0, allowed};
};

/**
 * The command lines of "sudo -l".
 *
 * @param {Object} policy
 * @param {Object[]} rules of the user
 * @returns {string[]}
 */
export const listLines = (policy, rules) => {
    const names = (list) => list.map((i) => `${i.not ? '!' : ''}${i.name}`).join(', ');
    const lines = [];
    const expand = (spec, not, depth) => {
        const alias = policy.aliases.Cmnd_Alias[spec.name];
        const negated = not !== spec.not;
        if (alias && depth < MAX_ALIAS_DEPTH) {
            return alias.flatMap((inner) => expand(inner, negated, depth + 1));
        }
        const args = spec.args === null ? '' : ` ${spec.args.replace(/,/g, '\\,')}`;
        return [`${negated ? '!' : ''}${spec.name}${args}`];
    };
    for (const rule of rules) {
        let current = null;
        let runas;
        let passwd = null;
        for (const spec of rule.commands) {
            if (current === null || spec.runas !== runas) {
                if (current !== null) {
                    lines.push(current);
                }
                runas = spec.runas;
                const users = runas === null ? 'root' : names(runas.users);
                const groups = runas === null || !runas.groups.length ? '' : ` : ${names(runas.groups)}`;
                current = `(${users}${groups}) `;
                passwd = null;
            } else {
                current += ', ';
            }
            if (spec.passwd !== passwd && spec.passwd !== null) {
                current += `${spec.passwd}: `;
                passwd = spec.passwd;
            }
            current += expand(spec, false, 0).join(', ');
        }
        if (current !== null) {
            lines.push(current);
        }
    }
    return lines;
};
