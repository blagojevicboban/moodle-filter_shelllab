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
 * Builtins that read or change the state of the shell: cd, read, set, export, local, source, test, sudo and the others.
 *
 * @module     filter_shelllab/engine/builtins_shell-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-bitwise, no-nested-ternary */

import {FsError, ERRORS, normalizePath, compareBytes} from './vfs-lazy';
import {parse, ParseError} from './parser-lazy';
import {evaluate, ArithError} from './arith-lazy';
import {testArgs, TestError} from './cond-lazy';
import {deparseFunction} from './deparse-lazy';
import {authorize, resolveCommand, sudoList} from './builtins_sudo-lazy';

/**
 * Quote a value the way declare -p and set print it.
 *
 * @param {string} v
 * @returns {string}
 */
const dquote = (v) => `"${v.replace(/(["\\$`])/g, '\\$1')}"`;

/**
 * Quote a value the way alias and set print it.
 *
 * @param {string} v
 * @returns {string}
 */
const squote = (v) => (/^[A-Za-z0-9_./:,@%+=-]+$/.test(v) && v !== '' ? v : `'${v.replace(/'/g, "'\\''")}'`);

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * The builtins of a shell.
 *
 * @param {Object} sh the shell
 * @returns {Object} name => (ctx) => exit status
 */
export const shellBuiltins = (sh) => {
    const p = () => sh.prefix();
    const assignArgs = (ctx, cmd, apply) => {
        let code = 0;
        for (const arg of ctx.args) {
            const m = /^([A-Za-z_][A-Za-z0-9_]*)(\+?=(.*))?$/s.exec(arg);
            if (!m) {
                ctx.err(`${p()}${cmd}: \`${arg}': not a valid identifier\n`);
                code = 1;
                continue;
            }
            if (m[2] !== undefined && sh.readonly && sh.readonly.has(m[1])) {
                ctx.err(`${p()}${m[1]}: readonly variable\n`);
                code = 1;
                continue;
            }
            apply(m[1], m[2] === undefined ? undefined : (m[2].startsWith('+') ? (sh.env[m[1]] ?? '') + m[3] : m[3]));
        }
        return code;
    };
    const splitOpts = (args, letters) => {
        const opts = {};
        let i = 0;
        while (i < args.length && /^[-+][A-Za-z]+$/.test(args[i])) {
            for (const f of args[i].slice(1)) {
                if (!letters.includes(f)) {
                    return {bad: `${args[i][0]}${f}`, opts, rest: args.slice(i)};
                }
                opts[f] = args[i][0] === '-';
            }
            i++;
        }
        if (args[i] === '--') {
            i++;
        }
        return {opts, rest: args.slice(i)};
    };
    const declarePrint = (ctx, names) => {
        for (const name of names) {
            const flags = (sh.exported.has(name) ? 'x' : '') + (sh.readonly && sh.readonly.has(name) ? 'r' : '');
            const v = sh.env[name];
            ctx.out(`declare -${flags || '-'} ${name}${v === undefined ? '' : `=${dquote(v)}`}\n`);
        }
    };
    const markReadonly = (name) => {
        sh.readonly = sh.readonly || new Set();
        sh.readonly.add(name);
    };

    const declare = (cmd) => (ctx) => {
        const {opts, rest, bad} = splitOpts(ctx.args, 'aAfFgilnprtux');
        if (bad) {
            ctx.err(`${p()}${cmd}: ${bad}: invalid option\n`);
            return 2;
        }
        if (opts.a || opts.A) {
            ctx.err(`${p()}${cmd}: ShellLab: arrays are not supported\n`);
            return 1;
        }
        if (cmd === 'local' && !sh.scopes.length) {
            ctx.err(`${p()}local: can only be used in a function\n`);
            return 1;
        }
        if (opts.f || opts.F) {
            for (const name of (rest.length ? rest : Object.keys(sh.functions).sort())) {
                if (sh.functions[name]) {
                    ctx.out(opts.F ? `declare -f ${name}\n` : deparseFunction(name, sh.functions[name]));
                }
            }
            return 0;
        }
        if (opts.p || (!rest.length && cmd !== 'local')) {
            const names = rest.length ? rest : Object.keys(sh.env).sort(compareBytes)
                .filter((n) => (!opts.x || sh.exported.has(n)) && (!opts.r || (sh.readonly && sh.readonly.has(n))));
            declarePrint(ctx, names);
            return 0;
        }
        return assignArgs({args: rest, err: ctx.err}, cmd, (name, value) => {
            if (cmd === 'local' || (sh.scopes.length && !opts.g && cmd !== 'readonly')) {
                sh.makeLocal(name);
            }
            if (value !== undefined) {
                sh.setVar(name, opts.i ? String(evaluate(value, {get: (n) => sh.param(n), set: (n, v) => sh.setVar(n, v)}))
                    : value);
            } else if (cmd === 'local' && sh.env[name] === undefined) {
                sh.env[name] = '';
                delete sh.env[name];
            }
            if (opts.x === true) {
                sh.exported.add(name);
            } else if (opts.x === false) {
                sh.exported.delete(name);
            }
            if (opts.r) {
                markReadonly(name);
            }
        });
    };

    const runText = (ctx, text, name) => {
        let tree;
        try {
            tree = parse(text);
        } catch (e) {
            if (e instanceof ParseError) {
                ctx.err(`${p()}${name}: line ${e.line}: ${e.message}\n`);
                return 2;
            }
            throw e;
        }
        sh.runList(tree, ctx.fds, ctx.reader);
        return sh.status;
    };

    const readLine = (ctx, raw, delim, count) => {
        const r = ctx.reader;
        let text = '';
        let eof = true;
        for (;;) {
            if (r.pos >= r.text.length) {
                break;
            }
            const c = r.text[r.pos++];
            if (count !== null && text.length >= count) {
                r.pos--;
                eof = false;
                break;
            }
            if (!raw && c === '\\' && r.pos < r.text.length) {
                const d = r.text[r.pos++];
                if (d !== '\n') {
                    text += `\\${d}`;
                }
                continue;
            }
            if (c === delim) {
                eof = false;
                break;
            }
            text += c;
            if (count !== null && text.length >= count) {
                eof = false;
                break;
            }
        }
        return {text, eof: eof && text === '' ? true : eof, any: text !== '' || !eof};
    };

    // The options of sudo; null after a message about wrong ones.
    const sudoOptions = (ctx) => {
        let args = ctx.args.slice();
        const opts = {user: 'root', list: false, other: null};
        while (args.length && args[0].startsWith('-')) {
            const option = args.shift();
            if (option === '--') {
                break;
            }
            if (option === '-i' || option === '-s') {
                ctx.err(`sudo: ${sh.t('msg_sudo_shell')}\n`);
                return null;
            }
            if (option === '-u') {
                opts.user = args.shift();
            } else if (option === '-U') {
                opts.other = args.shift() ?? null;
                opts.list = true;
            } else if (/^-l+$/.test(option)) {
                opts.list = true;
            }
        }
        return Object.assign(opts, {args});
    };

    // Switch the account of the shell (su); leaveUser() undoes the last switch.
    const enterUser = (name, login) => {
        const home = sh.users[name].home;
        sh.userStack.push({user: sh.user, uid: sh.vfs.uid, gid: sh.vfs.gid, groups: sh.vfs.groups, cwd: sh.cwd,
            env: Object.assign({}, sh.env)});
        sh.user = name;
        sh.becomeUser(name);
        Object.assign(sh.env, {HOME: home, USER: name, LOGNAME: name});
        if (login) {
            sh.cwd = home;
            sh.env.PWD = home;
        }
    };
    const leaveUser = () => {
        const back = sh.userStack.pop();
        sh.user = back.user;
        sh.vfs.uid = back.uid;
        sh.vfs.gid = back.gid;
        sh.vfs.groups = back.groups;
        sh.cwd = back.cwd;
        sh.env = back.env;
    };

    const su = (ctx) => {
        let login = false;
        let command = null;
        const args = [];
        const rest = ctx.args.slice();
        while (rest.length) {
            const option = rest.shift();
            if (option === '--') {
                args.push(...rest);
                break;
            }
            if (!option.startsWith('-')) {
                args.push(option);
            } else if (option === '-' || option === '-l' || option === '--login') {
                login = true;
            } else if (option === '-c' || option === '--command') {
                command = rest.shift() ?? null;
            } else {
                ctx.err(`su: invalid option -- '${option.replace(/^-+/, '')}'\nTry 'su --help' for more information.\n`);
                return 1;
            }
        }
        const name = args[0] ?? 'root';
        if (!sh.users[name]) {
            ctx.err(`su: user ${name} does not exist or the user entry does not contain all the required fields\n`);
            return 1;
        }
        // The accounts of a lab have no passwords: any account can be entered from another one, root only by root.
        if (name === 'root' && sh.vfs.uid !== 0) {
            ctx.err('su: Authentication failure\n');
            return 1;
        }
        enterUser(name, login);
        if (command !== null) {
            try {
                return sh.runText(command, '', ctx.fds, false).status;
            } finally {
                leaveUser();
            }
        }
        return 0;
    };

    const sudo = (ctx) => {
        const opts = sudoOptions(ctx);
        if (!opts) {
            return 1;
        }
        if (opts.list) {
            return sudoList(ctx, opts.other, opts.args);
        }
        const {args, user} = opts;
        if (!args.length) {
            ctx.err('usage: sudo [-u user] command [arg ...]\n');
            return 1;
        }
        if (!sh.users[user]) {
            ctx.err(`sudo: unknown user ${user}\n`);
            return 1;
        }
        const command = resolveCommand(sh, args);
        if (command) {
            if (!authorize(ctx, user, command)) {
                return 1;
            }
            // A system path such as /usr/bin/id names a built-in command of the machine.
            if (command.builtin) {
                args[0] = command.name;
            }
        }
        const before = {uid: sh.vfs.uid, gid: sh.vfs.gid, groups: sh.vfs.groups, user: sh.sudoUser, depth: sh.userStack.length};
        sh.becomeUser(user);
        sh.sudoUser = user;
        try {
            const allowed = ['echo', 'test', '[', 'printf', 'true', 'false', 'kill', 'sudo', 'su'];
            if (sh.builtinTable[args[0]] && !allowed.includes(args[0])) {
                ctx.err(`sudo: ${args[0]}: command not found\n`);
                return 1;
            }
            return sh.execArgv(args, ctx.fds, ctx.reader);
        } finally {
            if (sh.userStack.length > before.depth) {
                // "sudo su" leaves the shell in the account that su entered.
                sh.becomeUser(sh.user);
            } else {
                sh.vfs.uid = before.uid;
                sh.vfs.gid = before.gid;
                sh.vfs.groups = before.groups;
            }
            sh.sudoUser = before.user;
        }
    };

    return {
        cd: (ctx) => {
            let args = ctx.args;
            while (args.length && /^-[LP]+$/.test(args[0])) {
                args = args.slice(1);
            }
            if (args[0] === '--') {
                args = args.slice(1);
            }
            let target = args[0] === undefined ? sh.env.HOME : args[0];
            if (args.length > 1) {
                ctx.err(`${p()}cd: too many arguments\n`);
                return 1;
            }
            if (args[0] === '-') {
                target = sh.env.OLDPWD;
                if (target === undefined) {
                    ctx.err(`${p()}cd: OLDPWD not set\n`);
                    return 1;
                }
            }
            if (target === undefined) {
                ctx.err(`${p()}cd: HOME not set\n`);
                return 1;
            }
            if (target === '') {
                return 0;
            }
            const path = normalizePath(target, sh.cwd);
            try {
                const node = sh.vfs.get(target, sh.cwd);
                if (node.type !== 'dir') {
                    throw new FsError('ENOTDIR', target);
                }
                if (!sh.vfs.can(node, 1)) {
                    throw new FsError('EACCES', target);
                }
            } catch (e) {
                if (e instanceof FsError) {
                    ctx.err(`${p()}cd: ${target}: ${ERRORS[e.code]}\n`);
                    return 1;
                }
                throw e;
            }
            sh.env.OLDPWD = sh.cwd;
            sh.cwd = path;
            sh.env.PWD = path;
            if (args[0] === '-') {
                ctx.out(`${path}\n`);
            }
            return 0;
        },
        pwd: (ctx) => {
            ctx.out(`${sh.cwd}\n`);
            return 0;
        },
        echo: (ctx) => {
            let newline = true;
            let escapes = false;
            let i = 0;
            while (i < ctx.args.length && /^-[neE]+$/.test(ctx.args[i])) {
                for (const f of ctx.args[i].slice(1)) {
                    if (f === 'n') {
                        newline = false;
                    } else if (f === 'e') {
                        escapes = true;
                    } else {
                        escapes = false;
                    }
                }
                i++;
            }
            let text = ctx.args.slice(i).join(' ');
            if (escapes) {
                const cut = text.indexOf('\\c');
                if (cut >= 0) {
                    text = text.slice(0, cut);
                    newline = false;
                }
                text = text.replace(/\\(0[0-7]{0,3}|x[0-9a-fA-F]{1,2}|[abefnrtv\\])/g, (m, e) => {
                    const map = {a: '\x07', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\'};
                    if (map[e] !== undefined) {
                        return map[e];
                    }
                    if (e[0] === 'x') {
                        return String.fromCharCode(parseInt(e.slice(1), 16));
                    }
                    return String.fromCharCode(parseInt(e.slice(1) || '0', 8));
                });
            }
            ctx.out(text + (newline ? '\n' : ''));
            return 0;
        },
        'export': (ctx) => {
            const {opts, rest, bad} = splitOpts(ctx.args, 'fnp');
            if (bad) {
                ctx.err(`${p()}export: ${bad}: invalid option\n`);
                return 2;
            }
            if (opts.p || !rest.length) {
                for (const name of [...sh.exported].filter((n) => sh.env[n] !== undefined).sort(compareBytes)) {
                    ctx.out(`declare -x ${name}=${dquote(sh.env[name])}\n`);
                }
                return 0;
            }
            return assignArgs({args: rest, err: ctx.err}, 'export', (name, value) => {
                if (value !== undefined) {
                    sh.setVar(name, value);
                }
                if (opts.n) {
                    sh.exported.delete(name);
                } else {
                    sh.exported.add(name);
                }
            });
        },
        unset: (ctx) => {
            const {opts, rest} = splitOpts(ctx.args, 'fvn');
            let code = 0;
            for (const name of rest) {
                if (opts.f) {
                    delete sh.functions[name];
                    continue;
                }
                if (!IDENT.test(name)) {
                    ctx.err(`${p()}unset: \`${name}': not a valid identifier\n`);
                    code = 1;
                    continue;
                }
                if (sh.readonly && sh.readonly.has(name)) {
                    ctx.err(`${p()}unset: ${name}: cannot unset: readonly variable\n`);
                    code = 1;
                    continue;
                }
                if (sh.env[name] === undefined && !opts.v && sh.functions[name]) {
                    delete sh.functions[name];
                    continue;
                }
                sh.makeLocal(name);
                delete sh.env[name];
                sh.exported.delete(name);
            }
            return code;
        },
        declare: declare('declare'),
        typeset: declare('typeset'),
        local: declare('local'),
        readonly: (ctx) => {
            const {rest} = splitOpts(ctx.args, 'p');
            if (!rest.length) {
                declarePrint(ctx, [...(sh.readonly || [])].sort(compareBytes));
                return 0;
            }
            return assignArgs({args: rest, err: ctx.err}, 'readonly', (name, value) => {
                if (value !== undefined) {
                    sh.setVar(name, value);
                }
                markReadonly(name);
            });
        },
        'true': () => 0,
        'false': () => 1,
        ':': () => 0,
        exit: (ctx) => {
            if (sh.userStack.length) {
                // Leave the shell that su started and return to the account before it.
                leaveUser();
                return 0;
            }
            if (ctx.args.length && !/^[-+]?[0-9]+$/.test(ctx.args[0])) {
                ctx.err(`${p()}exit: ${ctx.args[0]}: numeric argument required\n`);
                throw sh.stop('exit', 2);
            }
            const code = ctx.args.length ? Number(ctx.args[0]) : sh.status;
            throw sh.stop('exit', ((code % 256) + 256) % 256);
        },
        'return': (ctx) => {
            if (ctx.args.length && !/^[-+]?[0-9]+$/.test(ctx.args[0])) {
                ctx.err(`${p()}return: ${ctx.args[0]}: numeric argument required\n`);
                throw sh.returnSignal(2);
            }
            const code = ctx.args.length ? Number(ctx.args[0]) : sh.status;
            if (!sh.depth) {
                ctx.err(`${p()}return: can only \`return' from a function or sourced script\n`);
                return 1;
            }
            throw sh.returnSignal(((code % 256) + 256) % 256);
        },
        'break': (ctx) => {
            const n = ctx.args.length ? Number(ctx.args[0]) : 1;
            if (!Number.isInteger(n) || n < 1) {
                ctx.err(`${p()}break: ${ctx.args[0]}: loop count out of range\n`);
                return 1;
            }
            throw sh.loopSignal('break', n);
        },
        'continue': (ctx) => {
            const n = ctx.args.length ? Number(ctx.args[0]) : 1;
            if (!Number.isInteger(n) || n < 1) {
                ctx.err(`${p()}continue: ${ctx.args[0]}: loop count out of range\n`);
                return 1;
            }
            throw sh.loopSignal('continue', n);
        },
        shift: (ctx) => {
            const n = ctx.args.length ? Number(ctx.args[0]) : 1;
            if (!Number.isInteger(n) || n < 0) {
                ctx.err(`${p()}shift: ${ctx.args[0]}: numeric argument required\n`);
                return 1;
            }
            if (n > sh.positional.length) {
                return 1;
            }
            sh.positional = sh.positional.slice(n);
            return 0;
        },
        set: (ctx) => {
            const args = ctx.args;
            if (!args.length) {
                for (const name of Object.keys(sh.env).sort(compareBytes)) {
                    ctx.out(`${name}=${squote(sh.env[name])}\n`);
                }
                return 0;
            }
            const names = {e: 'errexit', u: 'nounset', x: 'xtrace', C: 'noclobber'};
            let i = 0;
            while (i < args.length) {
                const a = args[i];
                if (a === '--') {
                    sh.positional = args.slice(i + 1);
                    return 0;
                }
                if ((a === '-o' || a === '+o') && i + 1 < args.length) {
                    const opt = args[i + 1];
                    if (!(opt in sh.options)) {
                        ctx.err(`${p()}set: ${opt}: invalid option name\n`);
                        return 1;
                    }
                    sh.options[opt] = a === '-o';
                    i += 2;
                    continue;
                }
                if (/^[-+][A-Za-z]+$/.test(a)) {
                    for (const f of a.slice(1)) {
                        if (!names[f]) {
                            ctx.err(`${p()}set: ${a[0]}${f}: invalid option\n`);
                            return 2;
                        }
                        sh.options[names[f]] = a[0] === '-';
                    }
                    i++;
                    continue;
                }
                sh.positional = args.slice(i);
                return 0;
            }
            return 0;
        },
        read: (ctx) => {
            let raw = false;
            let delim = '\n';
            let count = null;
            let prompt = '';
            const names = [];
            const args = ctx.args;
            for (let i = 0; i < args.length; i++) {
                const a = args[i];
                if (a === '-r') {
                    raw = true;
                } else if (a === '-p') {
                    prompt = args[++i] ?? '';
                } else if (a === '-d') {
                    delim = (args[++i] ?? '')[0] ?? '\0';
                } else if (a === '-n' || a === '-N') {
                    count = Number(args[++i]);
                } else if (a === '-s' || a === '-e') {
                    continue;
                } else if (a === '-t') {
                    i++;
                } else if (/^-r[a-z]*$/.test(a)) {
                    raw = true;
                } else if (a.startsWith('-')) {
                    ctx.err(`${p()}read: ${a}: invalid option\n`);
                    return 2;
                } else {
                    if (!IDENT.test(a)) {
                        ctx.err(`${p()}read: \`${a}': not a valid identifier\n`);
                        return 1;
                    }
                    names.push(a);
                }
            }
            if (prompt && ctx.reader.terminal) {
                ctx.err(prompt);
            }
            const {text, eof} = readLine(ctx, raw, delim, count);
            const ifs = sh.env.IFS ?? ' \t\n';
            const unescape = (s) => (raw ? s : s.replace(/\\(.)/g, '$1'));
            if (!names.length) {
                sh.setVar('REPLY', unescape(text));
                return eof ? 1 : 0;
            }
            const isWs = (c) => (c === ' ' || c === '\t' || c === '\n') && ifs.includes(c);
            const isSep = (c) => ifs.includes(c);
            let i = 0;
            const skipWs = () => {
                while (i < text.length && isWs(text[i])) {
                    i++;
                }
            };
            skipWs();
            names.forEach((name, k) => {
                if (k === names.length - 1) {
                    let rest = text.slice(i);
                    const escaped = (s) => !raw && s.length > 1 && s[s.length - 2] === '\\';
                    while (rest.length && isWs(rest[rest.length - 1]) && !escaped(rest)) {
                        rest = rest.slice(0, -1);
                    }
                    sh.setVar(name, unescape(rest));
                    return;
                }
                let field = '';
                while (i < text.length && !isSep(text[i])) {
                    if (!raw && text[i] === '\\' && i + 1 < text.length) {
                        field += text[i + 1];
                        i += 2;
                        continue;
                    }
                    field += text[i];
                    i++;
                }
                skipWs();
                if (i < text.length && isSep(text[i]) && !isWs(text[i])) {
                    i++;
                    skipWs();
                }
                sh.setVar(name, field);
            });
            return eof ? 1 : 0;
        },
        source: (ctx) => {
            if (!ctx.args.length) {
                ctx.err(`${p()}${ctx.name}: filename argument required\n${ctx.name}: usage: ${ctx.name} filename [arguments]\n`);
                return 2;
            }
            let text;
            try {
                text = sh.vfs.readFile(ctx.args[0], sh.cwd);
            } catch (e) {
                if (e instanceof FsError) {
                    ctx.err(`${p()}${ctx.args[0]}: ${ERRORS[e.code] || e.code}\n`);
                    return 1;
                }
                throw e;
            }
            return sh.sourceText(text, ctx.args[0], ctx.args.slice(1), ctx.fds, ctx.reader);
        },
        '.': (ctx) => sh.builtinTable.source(ctx),
        eval: (ctx) => runText(ctx, ctx.args.join(' '), 'eval'),
        test: (ctx) => {
            try {
                return testArgs(ctx.args, sh, 'test') ? 0 : 1;
            } catch (e) {
                if (e instanceof TestError) {
                    ctx.err(`${p()}${e.message}\n`);
                    return 2;
                }
                throw e;
            }
        },
        '[': (ctx) => {
            if (ctx.args[ctx.args.length - 1] !== ']') {
                ctx.err(`${p()}[: missing \`]'\n`);
                return 2;
            }
            try {
                return testArgs(ctx.args.slice(0, -1), sh, '[') ? 0 : 1;
            } catch (e) {
                if (e instanceof TestError) {
                    ctx.err(`${p()}${e.message}\n`);
                    return 2;
                }
                throw e;
            }
        },
        let: (ctx) => {
            if (!ctx.args.length) {
                ctx.err(`${p()}let: expression expected\n`);
                return 1;
            }
            let v = 0n;
            for (const a of ctx.args) {
                try {
                    v = evaluate(a, {get: (n) => sh.param(n), set: (n, x) => sh.setVar(n, x)});
                } catch (e) {
                    if (e instanceof ArithError) {
                        ctx.err(`${p()}let: ${a}: ${e.message} (error token is "${e.token}")\n`);
                        return 1;
                    }
                    throw e;
                }
            }
            return v !== 0n ? 0 : 1;
        },
        history: (ctx) => {
            if (ctx.args[0] === '-c') {
                ctx.err(`history: ${sh.t('msg_history_clear')}\n`);
                return 1;
            }
            const n = ctx.args.length ? Number(ctx.args[0]) : sh.history.length;
            const start = Math.max(0, sh.history.length - n);
            sh.history.slice(start).forEach((line, i) => ctx.out(`${String(start + i + 1).padStart(5)}  ${line}\n`));
            return 0;
        },
        alias: (ctx) => {
            if (!ctx.args.length || ctx.args[0] === '-p') {
                for (const name of Object.keys(sh.aliases).sort(compareBytes)) {
                    ctx.out(`alias ${name}='${sh.aliases[name].replace(/'/g, "'\\''")}'\n`);
                }
                return 0;
            }
            let code = 0;
            for (const a of ctx.args) {
                const k = a.indexOf('=');
                if (k > 0) {
                    sh.aliases[a.slice(0, k)] = a.slice(k + 1);
                } else if (sh.aliases[a] !== undefined) {
                    ctx.out(`alias ${a}='${sh.aliases[a].replace(/'/g, "'\\''")}'\n`);
                } else {
                    ctx.err(`${p()}alias: ${a}: not found\n`);
                    code = 1;
                }
            }
            return code;
        },
        unalias: (ctx) => {
            if (ctx.args[0] === '-a') {
                sh.aliases = {};
                return 0;
            }
            let code = 0;
            for (const a of ctx.args) {
                if (sh.aliases[a] === undefined) {
                    ctx.err(`${p()}unalias: ${a}: not found\n`);
                    code = 1;
                } else {
                    delete sh.aliases[a];
                }
            }
            return code;
        },
        type: (ctx) => {
            let code = 0;
            const terse = ctx.args[0] === '-t';
            for (const name of ctx.args.filter((a) => !a.startsWith('-'))) {
                const k = sh.lookup(name);
                if (!k) {
                    if (!terse) {
                        ctx.err(`${p()}type: ${name}: not found\n`);
                    }
                    code = 1;
                    continue;
                }
                if (terse) {
                    ctx.out(`${k.kind}\n`);
                } else if (k.kind === 'alias') {
                    ctx.out(`${name} is aliased to \`${k.text}'\n`);
                } else if (k.kind === 'keyword') {
                    ctx.out(`${name} is a shell keyword\n`);
                } else if (k.kind === 'function') {
                    ctx.out(`${name} is a function\n${deparseFunction(name, sh.functions[name])}`);
                } else if (k.kind === 'builtin') {
                    ctx.out(`${name} is a shell builtin\n`);
                } else {
                    ctx.out(`${name} is ${k.path}\n`);
                }
            }
            return code;
        },
        command: (ctx) => {
            if (ctx.args[0] === '-v' || ctx.args[0] === '-V') {
                let code = 0;
                for (const name of ctx.args.slice(1)) {
                    const k = sh.lookup(name);
                    if (!k) {
                        code = 1;
                    } else if (k.kind === 'file') {
                        ctx.out(`${k.path}\n`);
                    } else if (k.kind === 'alias') {
                        ctx.out(`alias ${name}='${k.text}'\n`);
                    } else {
                        ctx.out(`${name}\n`);
                    }
                }
                return code;
            }
            if (!ctx.args.length) {
                return 0;
            }
            const saved = sh.functions;
            sh.functions = {};
            try {
                return sh.execArgv(ctx.args, ctx.fds, ctx.reader);
            } finally {
                sh.functions = saved;
            }
        },
        builtin: (ctx) => {
            const b = sh.builtinTable[ctx.args[0]];
            if (!b) {
                ctx.err(`${p()}builtin: ${ctx.args[0]}: not a shell builtin\n`);
                return 1;
            }
            return b(Object.assign({}, ctx, {name: ctx.args[0], args: ctx.args.slice(1)}));
        },
        exec: (ctx) => {
            if (!ctx.args.length) {
                return 0;
            }
            const code = sh.execArgv(ctx.args, ctx.fds, ctx.reader);
            throw sh.stop('exit', code);
        },
        umask: (ctx) => {
            const symbolic = ctx.args[0] === '-S';
            const arg = ctx.args.filter((a) => a !== '-S')[0];
            if (arg === undefined) {
                const m = sh.vfs.umask;
                if (symbolic) {
                    const part = (shift) => {
                        const bits = (~m >> shift) & 7;
                        return (bits & 4 ? 'r' : '') + (bits & 2 ? 'w' : '') + (bits & 1 ? 'x' : '');
                    };
                    ctx.out(`u=${part(6)},g=${part(3)},o=${part(0)}\n`);
                } else {
                    ctx.out(`${m.toString(8).padStart(4, '0')}\n`);
                }
                return 0;
            }
            if (!/^[0-7]{1,4}$/.test(arg)) {
                ctx.err(`${p()}umask: ${arg}: octal number out of range\n`);
                return 1;
            }
            sh.vfs.umask = parseInt(arg, 8);
            return 0;
        },
        wait: () => 0,
        jobs: () => 0,
        trap: () => 0,
        shopt: () => 0,
        hash: () => 0,
        sudo,
        su,
        bash: (ctx) => {
            let args = ctx.args.slice();
            const saved = Object.assign({}, sh.options);
            let check = false;
            while (args.length && /^-[exnuv]+$/.test(args[0])) {
                for (const f of args[0].slice(1)) {
                    if (f === 'x') {
                        sh.options.xtrace = true;
                    } else if (f === 'e') {
                        sh.options.errexit = true;
                    } else if (f === 'u') {
                        sh.options.nounset = true;
                    } else if (f === 'n') {
                        check = true;
                    }
                }
                args = args.slice(1);
            }
            try {
                if (args[0] === '-c') {
                    if (args.length < 2) {
                        ctx.err(`${ctx.name}: -c: option requires an argument\n`);
                        return 2;
                    }
                    return sh.subshell(() => {
                        sh.positional = args.slice(3);
                        sh.argv0 = args[2] ?? ctx.name;
                        return runText(ctx, args[1], ctx.name);
                    });
                }
                if (!args.length) {
                    ctx.err(`${ctx.name}: ${sh.t('msg_nested_shell')}\n`);
                    return 1;
                }
                if (check) {
                    try {
                        parse(sh.vfs.readFile(args[0], sh.cwd), {script: true});
                        return 0;
                    } catch (e) {
                        if (e instanceof ParseError) {
                            ctx.err(`${args[0]}: line ${e.line}: ${e.message}\n`);
                            return 2;
                        }
                        if (e instanceof FsError) {
                            ctx.err(`${ctx.name}: ${args[0]}: ${ERRORS[e.code]}\n`);
                            return 127;
                        }
                        throw e;
                    }
                }
                let node;
                try {
                    node = sh.vfs.get(args[0], sh.cwd);
                } catch (e) {
                    if (e instanceof FsError) {
                        ctx.err(`${ctx.name}: ${args[0]}: ${ERRORS[e.code]}\n`);
                        return 127;
                    }
                    throw e;
                }
                if (node.type === 'dir') {
                    ctx.err(`${ctx.name}: ${args[0]}: Is a directory\n`);
                    return 126;
                }
                if (!sh.vfs.can(node, 4)) {
                    ctx.err(`${ctx.name}: ${args[0]}: Permission denied\n`);
                    return 126;
                }
                return sh.runScript(node.content, args[0], args.slice(1), ctx.fds, ctx.reader);
            } finally {
                sh.options = saved;
            }
        },
        sh: (ctx) => sh.builtinTable.bash(ctx),
    };
};
