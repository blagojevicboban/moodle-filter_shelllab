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
 * The sed command (a GNU sed 4.9 subset): addresses, ranges, s, y, d, p, a, i, c, q, =, hold space, branches, -i.
 *
 * @module     filter_shelllab/engine/sed-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, max-depth, no-loop-func, no-nested-ternary */

import {FsError, ERRORS} from './vfs-lazy';
import {posixToJs} from './builtins_text-lazy';

/** A script error with the position GNU sed reports. */
class SedError extends Error {
    /**
     * @param {string} message
     * @param {number} pos 1-based character
     */
    constructor(message, pos) {
        super(message);
        this.pos = pos;
    }
}

/**
 * Translate a sed regex (delimiter escapes, \n, \t) to a JavaScript RegExp source.
 *
 * @param {string} re
 * @param {string} delim
 * @param {boolean} extended
 * @returns {string}
 */
const regexSource = (re, delim, extended) => {
    let out = '';
    for (let i = 0; i < re.length; i++) {
        if (re[i] === '\\' && i + 1 < re.length) {
            const n = re[i + 1];
            if (n === delim && delim !== '\\') {
                out += /[.*[\]^$+?(){}|]/.test(n) ? `\\${n}` : n;
            } else if (n === 'n') {
                out += '\n';
            } else if (n === 't') {
                out += '\t';
            } else {
                out += `\\${n}`;
            }
            i++;
            continue;
        }
        out += re[i];
    }
    return posixToJs(out, extended);
};

/**
 * Parse a sed script.
 *
 * @param {string} src
 * @param {boolean} extended
 * @returns {Array<Object>} commands (blocks are nested)
 */
const parseScript = (src, extended) => {
    let i = 0;
    const peek = () => src[i];
    const skipSpace = () => {
        while (i < src.length && /[ \t]/.test(src[i])) {
            i++;
        }
    };
    const readDelimited = (delim, what) => {
        let s = '';
        while (i < src.length && src[i] !== delim) {
            if (src[i] === '\\' && i + 1 < src.length) {
                s += src[i] + src[i + 1];
                i += 2;
                continue;
            }
            if (src[i] === '\n' && what !== 'regex') {
                s += src[i++];
                continue;
            }
            s += src[i++];
        }
        if (i >= src.length) {
            throw new SedError(what === 'regex' ? 'unterminated address regex' : `unterminated \`${what}' command`, src.length);
        }
        i++;
        return s;
    };
    const makeRegex = (text, delim, flags) => {
        if (text === '') {
            return {empty: true, flags};
        }
        try {
            return {re: new RegExp(regexSource(text, delim, extended), flags + 'u'), flags};
        } catch (e) {
            throw new SedError('Invalid preceding regular expression', i);
        }
    };
    const address = () => {
        const c = peek();
        if (c === '$') {
            i++;
            return {t: 'last'};
        }
        if (/[0-9]/.test(c)) {
            let n = '';
            while (/[0-9]/.test(peek() ?? '')) {
                n += src[i++];
            }
            if (peek() === '~') {
                i++;
                let step = '';
                while (/[0-9]/.test(peek() ?? '')) {
                    step += src[i++];
                }
                return {t: 'step', first: Number(n), step: Number(step || 0)};
            }
            return {t: 'line', n: Number(n)};
        }
        if (c === '/' || c === '\\') {
            let delim = '/';
            if (c === '\\') {
                delim = src[i + 1];
                i++;
            }
            i++;
            const text = readDelimited(delim, 'regex');
            let flags = '';
            while (peek() === 'I' || peek() === 'M') {
                flags += src[i++] === 'I' ? 'i' : 'm';
            }
            return Object.assign({t: 'regex'}, makeRegex(text, delim, flags));
        }
        return null;
    };
    const readLabel = () => {
        skipSpace();
        let s = '';
        while (i < src.length && src[i] !== '\n' && src[i] !== ';') {
            s += src[i++];
        }
        return s.trim();
    };
    const readText = () => {
        // Commands a, i, c: "a\" newline text, "a\text" or the GNU one-liner "a text".
        skipSpace();
        if (src[i] === '\\') {
            i++;
            if (src[i] === '\n') {
                i++;
            }
        }
        let s = '';
        while (i < src.length && src[i] !== '\n') {
            if (src[i] === '\\' && i + 1 < src.length) {
                s += src[i + 1] === '\n' ? '\n' : src[i + 1];
                i += 2;
                continue;
            }
            s += src[i++];
        }
        return s;
    };
    const readFileName = () => {
        skipSpace();
        let s = '';
        while (i < src.length && src[i] !== '\n') {
            s += src[i++];
        }
        return s;
    };
    const endCommand = () => {
        skipSpace();
        if (i < src.length && !/[;\n}#]/.test(src[i])) {
            throw new SedError(`extra characters after command`, i + 1);
        }
        if (src[i] === ';' || src[i] === '\n') {
            i++;
        }
    };
    const list = (inBlock) => {
        const cmds = [];
        for (;;) {
            while (i < src.length && /[ \t\n;]/.test(src[i])) {
                i++;
            }
            if (i >= src.length) {
                if (inBlock) {
                    throw new SedError('unmatched `{\'', 0);
                }
                return cmds;
            }
            if (src[i] === '#') {
                while (i < src.length && src[i] !== '\n') {
                    i++;
                }
                continue;
            }
            if (src[i] === '}') {
                if (!inBlock) {
                    throw new SedError('unexpected `}\'', i + 1);
                }
                i++;
                return cmds;
            }
            const cmd = {a1: null, a2: null, neg: false};
            cmd.a1 = address();
            if (cmd.a1 && peek() === ',') {
                i++;
                skipSpace();
                if (peek() === '+' || peek() === '~') {
                    const kind = src[i++];
                    let n = '';
                    while (/[0-9]/.test(peek() ?? '')) {
                        n += src[i++];
                    }
                    cmd.a2 = {t: kind === '+' ? 'plus' : 'mult', n: Number(n)};
                } else {
                    cmd.a2 = address();
                    if (!cmd.a2) {
                        throw new SedError('unexpected `,\'', i + 1);
                    }
                }
            }
            skipSpace();
            while (peek() === '!') {
                cmd.neg = true;
                i++;
                skipSpace();
            }
            const c = src[i++];
            if (c === undefined) {
                throw new SedError('missing command', i);
            }
            cmd.c = c;
            switch (c) {
                case '{':
                    cmd.body = list(true);
                    break;
                case 's': {
                    const delim = src[i++];
                    if (delim === undefined || delim === '\n' || delim === '\\') {
                        throw new SedError('unterminated `s\' command', i);
                    }
                    const pattern = readDelimited(delim, 's');
                    const repl = readDelimited(delim, 's');
                    cmd.repl = repl;
                    cmd.delim = delim;
                    let flags = '';
                    cmd.global = false;
                    cmd.nth = 1;
                    cmd.print = false;
                    while (i < src.length && /[gpiImMe0-9w]/.test(src[i])) {
                        const f = src[i++];
                        if (f === 'g') {
                            cmd.global = true;
                        } else if (f === 'p') {
                            cmd.print = true;
                        } else if (f === 'i' || f === 'I') {
                            flags += 'i';
                        } else if (f === 'm' || f === 'M') {
                            flags += 'm';
                        } else if (f === 'w') {
                            cmd.wfile = readFileName();
                        } else if (/[0-9]/.test(f)) {
                            let n = f;
                            while (/[0-9]/.test(src[i] ?? '')) {
                                n += src[i++];
                            }
                            cmd.nth = Number(n);
                            if (cmd.nth === 0) {
                                throw new SedError('number option to `s\' command may not be zero', i);
                            }
                        }
                    }
                    if (i < src.length && !/[ \t;\n}#]/.test(src[i])) {
                        throw new SedError('unknown option to `s\'', i + 1);
                    }
                    cmd.regex = makeRegex(pattern, delim, flags);
                    endCommand();
                    break;
                }
                case 'y': {
                    const delim = src[i++];
                    const unq = (t) => t.replace(/\\(.)/g, (m, ch) => (ch === 'n' ? '\n' : (ch === delim ? delim : ch)));
                    const a = [...unq(readDelimited(delim, 'y'))];
                    const b = [...unq(readDelimited(delim, 'y'))];
                    if (a.length !== b.length) {
                        throw new SedError('strings for `y\' command are different lengths', i);
                    }
                    cmd.map = new Map(a.map((ch, k) => [ch, b[k]]));
                    endCommand();
                    break;
                }
                case 'a': case 'i': case 'c':
                    cmd.text = readText();
                    break;
                case 'q': case 'Q': case 'l': case 'L': {
                    skipSpace();
                    let n = '';
                    while (/[0-9]/.test(peek() ?? '')) {
                        n += src[i++];
                    }
                    cmd.code = n === '' ? 0 : Number(n);
                    endCommand();
                    break;
                }
                case ':':
                    if (cmd.a1) {
                        throw new SedError(': doesn\'t want any addresses', i);
                    }
                    cmd.label = readLabel();
                    if (src[i] === ';' || src[i] === '\n') {
                        i++;
                    }
                    break;
                case 'b': case 't': case 'T':
                    cmd.label = readLabel();
                    if (src[i] === ';' || src[i] === '\n') {
                        i++;
                    }
                    break;
                case 'r': case 'R': case 'w': case 'W':
                    cmd.file = readFileName();
                    break;
                case 'd': case 'D': case 'p': case 'P': case 'n': case 'N': case 'g': case 'G': case 'h': case 'H':
                case 'x': case '=': case 'z': case 'F':
                    endCommand();
                    break;
                default:
                    throw new SedError(`unknown command: \`${c}'`, i);
            }
            cmds.push(cmd);
        }
    };
    return list(false);
};

/**
 * Build the replacement of an s command.
 *
 * @param {string} repl template
 * @param {Array} m match (m[0] whole, m[1..] groups)
 * @returns {string}
 */
const replacement = (repl, m) => {
    let out = '';
    let mode = '';
    let once = '';
    const add = (text) => {
        for (const ch of text) {
            let c = ch;
            if (once) {
                c = once === 'u' ? c.toUpperCase() : c.toLowerCase();
                once = '';
            } else if (mode) {
                c = mode === 'U' ? c.toUpperCase() : c.toLowerCase();
            }
            out += c;
        }
    };
    for (let i = 0; i < repl.length; i++) {
        const c = repl[i];
        if (c === '&') {
            add(m[0]);
            continue;
        }
        if (c === '\\' && i + 1 < repl.length) {
            const n = repl[++i];
            if (/[0-9]/.test(n)) {
                add(m[Number(n)] ?? '');
            } else if (n === 'n') {
                add('\n');
            } else if (n === 't') {
                add('\t');
            } else if (n === 'U' || n === 'L') {
                mode = n;
            } else if (n === 'E') {
                mode = '';
            } else if (n === 'u' || n === 'l') {
                once = n;
            } else {
                add(n);
            }
            continue;
        }
        add(c);
    }
    return out;
};

/**
 * Escape the pattern space like the l command.
 *
 * @param {string} s
 * @param {number} width
 * @returns {string}
 */
const listText = (s, width) => {
    const esc = {'\\': '\\\\', '\x07': '\\a', '\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\v': '\\v'};
    let line = '';
    let out = '';
    for (const ch of s) {
        let t = esc[ch];
        if (t === undefined) {
            const code = ch.charCodeAt(0);
            t = code < 32 || code === 127 ? `\\${code.toString(8).padStart(3, '0')}` : ch;
        }
        if (width > 1 && line.length + t.length > width - 1) {
            out += line + '\\\n';
            line = '';
        }
        line += t;
    }
    return `${out}${line}$\n`;
};

/**
 * The sed command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
export const sed = (ctx) => {
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    const scripts = [];
    const files = [];
    let quiet = false;
    let extended = false;
    let inPlace = null;
    let separate = false;
    const args = ctx.args;
    for (let k = 0; k < args.length; k++) {
        const a = args[k];
        if (a === '--') {
            files.push(...args.slice(k + 1));
            break;
        }
        if (a === '-n' || a === '--quiet' || a === '--silent') {
            quiet = true;
        } else if (a === '-E' || a === '-r' || a === '--regexp-extended') {
            extended = true;
        } else if (a === '-s' || a === '--separate') {
            separate = true;
        } else if (a === '-e' || a === '--expression') {
            if (k + 1 >= args.length) {
                ctx.err("sed: option requires an argument -- 'e'\nUsage: sed [OPTION]... {script-only-if-no-other-script} " +
                    '[input-file]...\n');
                return 1;
            }
            scripts.push(args[++k]);
        } else if (a.startsWith('--expression=')) {
            scripts.push(a.slice(13));
        } else if (a === '-f' || a === '--file') {
            const name = args[++k];
            try {
                scripts.push(vfs.readFile(name, sh.cwd).replace(/\n$/, ''));
            } catch (e) {
                if (!(e instanceof FsError)) {
                    throw e;
                }
                ctx.err(`sed: couldn't open file ${name}: ${ERRORS[e.code]}\n`);
                return 1;
            }
        } else if (a.startsWith('-i') || a.startsWith('--in-place')) {
            inPlace = a.startsWith('-i') ? a.slice(2) : a.replace(/^--in-place=?/, '');
            separate = true;
        } else if (/^-[nEsr]+$/.test(a)) {
            quiet = quiet || a.includes('n');
            extended = extended || /[Er]/.test(a);
            separate = separate || a.includes('s');
        } else if (/^-[nEsr]*e$/.test(a) && k + 1 < args.length) {
            quiet = quiet || a.includes('n');
            extended = extended || /[Er]/.test(a);
            scripts.push(args[++k]);
        } else if (a.startsWith('-') && a.length > 1) {
            ctx.err(`sed: ${a.startsWith('--') ? `unrecognized option '${a}'` : `invalid option -- '${a[1]}'`}\n` +
                'Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...\n');
            return 1;
        } else {
            files.push(a);
        }
    }
    if (!scripts.length) {
        if (!files.length) {
            ctx.err('Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...\n');
            return 1;
        }
        scripts.push(files.shift());
    }
    let program;
    try {
        program = parseScript(scripts.join('\n'), extended);
    } catch (e) {
        if (!(e instanceof SedError)) {
            throw e;
        }
        ctx.err(`sed: -e expression #1, char ${e.pos}: ${e.message}\n`);
        return 1;
    }
    if (inPlace !== null && !files.length) {
        ctx.err('sed: no input files\n');
        return 1;
    }
    // Labels of the whole program, as [block, index] for the branch commands.
    const labels = new Map();
    const collect = (cmds) => cmds.forEach((c, idx) => {
        if (c.c === ':') {
            labels.set(c.label, {cmds, idx});
        }
        if (c.body) {
            collect(c.body);
        }
    });
    collect(program);
    for (const cmds of [program]) {
        const check = (list) => list.forEach((c) => {
            if ('btT'.includes(c.c) && c.label && !labels.has(c.label)) {
                throw new SedError(`can't find label for jump to \`${c.label}'`, 0);
            }
            if (c.body) {
                check(c.body);
            }
        });
        try {
            check(cmds);
        } catch (e) {
            ctx.err(`sed: ${e.message}\n`);
            return 1;
        }
    }

    let code = 0;
    let lastRegex = null;
    const writeFiles = new Map();
    const writeTo = (name, text) => {
        if (name === '/dev/stdout') {
            ctx.out(text);
            return;
        }
        writeFiles.set(name, (writeFiles.get(name) ?? '') + text);
    };
    // Each unit is a list of input sources processed as one stream.
    const sources = (files.length ? files : ['-']).map((name) => {
        if (name === '-') {
            return {name, text: ctx.stdin};
        }
        try {
            const node = vfs.get(name, sh.cwd);
            if (node.type === 'dir') {
                ctx.err(inPlace !== null ? `sed: couldn't edit ${name}: not a regular file\n` : `sed: read error on ${name}: ` +
                    'Is a directory\n');
                code = inPlace !== null ? 4 : 2;
                return null;
            }
            return {name, text: vfs.readFile(name, sh.cwd)};
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            ctx.err(`sed: can't read ${name}: ${ERRORS[e.code]}\n`);
            code = 2;
            return null;
        }
    }).filter((s) => s !== null);
    const units = separate ? sources.map((s) => [s]) : [sources];
    let quitAll = false;
    for (const unit of units) {
        if (quitAll) {
            break;
        }
        const lines = [];
        for (const s of unit) {
            if (s.text === '') {
                continue;
            }
            const parts = s.text.split('\n');
            const lastNl = parts[parts.length - 1] === '';
            if (lastNl) {
                parts.pop();
            }
            parts.forEach((p, k) => lines.push({text: p, nl: k < parts.length - 1 || lastNl}));
        }
        let out = '';
        let pos = 0;
        let lineNo = 0;
        let hold = '';
        let ps = '';
        let psNl = true;
        let appendQueue = '';
        const ranges = new Map();
        const emit = (text, nl = true) => {
            out += text + (nl ? '\n' : '');
        };
        const flushAppend = () => {
            out += appendQueue;
            appendQueue = '';
        };
        const readLine = () => {
            if (pos >= lines.length) {
                return false;
            }
            const l = lines[pos++];
            lineNo++;
            ps = l.text;
            psNl = l.nl;
            return true;
        };
        const isLast = () => pos >= lines.length;
        const testRegex = (r, text) => {
            let re = r.re;
            if (r.empty) {
                if (!lastRegex) {
                    throw new SedError('no previous regular expression', 0);
                }
                re = new RegExp(lastRegex.source, r.flags ? r.flags + 'u' : lastRegex.flags);
            } else {
                lastRegex = re;
            }
            re.lastIndex = 0;
            return re.test(text);
        };
        const matchAddr = (a) => {
            switch (a.t) {
                case 'line': return lineNo === a.n;
                case 'last': return isLast();
                case 'step': return a.step <= 0 ? lineNo === a.first : lineNo >= a.first && (lineNo - a.first) % a.step === 0;
                case 'regex': return testRegex(a, ps);
                default: return false;
            }
        };
        const selected = (cmd) => {
            if (!cmd.a1) {
                return true;
            }
            if (!cmd.a2) {
                return matchAddr(cmd.a1);
            }
            let r = ranges.get(cmd);
            if (r && r.active) {
                let end = false;
                if (cmd.a2.t === 'line') {
                    end = lineNo >= cmd.a2.n;
                } else if (cmd.a2.t === 'plus') {
                    end = lineNo >= r.start + cmd.a2.n;
                } else if (cmd.a2.t === 'mult') {
                    end = cmd.a2.n <= 0 || lineNo % cmd.a2.n === 0;
                } else {
                    end = matchAddr(cmd.a2);
                }
                if (end) {
                    r.active = false;
                    r.ended = true;
                }
                return true;
            }
            const startsAtZero = cmd.a1.t === 'line' && cmd.a1.n === 0;
            if (startsAtZero ? lineNo === 1 || !r : matchAddr(cmd.a1)) {
                if (startsAtZero && r) {
                    return false;
                }
                r = {active: true, start: lineNo, ended: false};
                ranges.set(cmd, r);
                if (startsAtZero && cmd.a2.t === 'regex' && matchAddr(cmd.a2)) {
                    r.active = false;
                    r.ended = true;
                } else if (cmd.a2.t === 'line' && cmd.a2.n <= lineNo) {
                    r.active = false;
                    r.ended = true;
                } else if (cmd.a2.t === 'plus' && cmd.a2.n === 0) {
                    r.active = false;
                    r.ended = true;
                } else if (cmd.a2.t === 'mult' && (cmd.a2.n <= 0 || lineNo % cmd.a2.n === 0)) {
                    r.active = false;
                    r.ended = true;
                }
                return true;
            }
            return false;
        };
        let substituted = false;
        // Run the commands of one cycle; returns 'end' (print and next), 'delete', 'restart' (D) or 'quit'.
        const runList = (cmds, startAt) => {
            for (let idx = startAt; idx < cmds.length; idx++) {
                const cmd = cmds[idx];
                sh.step();
                if (cmd.c === ':') {
                    continue;
                }
                if (selected(cmd) === cmd.neg) {
                    continue;
                }
                switch (cmd.c) {
                    case '{': {
                        const r = runList(cmd.body, 0);
                        if (r !== null) {
                            return r;
                        }
                        break;
                    }
                    case 's': {
                        let re = cmd.regex.re;
                        if (cmd.regex.empty) {
                            if (!lastRegex) {
                                throw new SedError('no previous regular expression', 0);
                            }
                            re = lastRegex;
                        } else {
                            lastRegex = re;
                        }
                        const g = new RegExp(re.source, re.flags.replace('g', '') + 'g');
                        let count = 0;
                        let done = false;
                        const result = ps.replace(g, (...m) => {
                            count++;
                            if (done || count < cmd.nth || (!cmd.global && count > cmd.nth)) {
                                return m[0];
                            }
                            if (!cmd.global) {
                                done = true;
                            }
                            const groups = m.slice(0, -2);
                            if (typeof groups[groups.length - 1] === 'object') {
                                groups.pop();
                            }
                            return replacement(cmd.repl, groups);
                        });
                        if (count >= cmd.nth) {
                            ps = result;
                            substituted = true;
                            if (cmd.print) {
                                emit(ps);
                            }
                            if (cmd.wfile) {
                                writeTo(cmd.wfile, ps + '\n');
                            }
                        }
                        break;
                    }
                    case 'y':
                        ps = [...ps].map((ch) => cmd.map.get(ch) ?? ch).join('');
                        break;
                    case 'd':
                        return 'delete';
                    case 'D': {
                        const nlAt = ps.indexOf('\n');
                        if (nlAt < 0) {
                            return 'delete';
                        }
                        ps = ps.slice(nlAt + 1);
                        return 'restart';
                    }
                    case 'p':
                        emit(ps);
                        break;
                    case 'P':
                        emit(ps.split('\n')[0]);
                        break;
                    case '=':
                        emit(String(lineNo));
                        break;
                    case 'l':
                        out += listText(ps, cmd.code || 70);
                        break;
                    case 'a':
                        appendQueue += cmd.text + '\n';
                        break;
                    case 'i':
                        emit(cmd.text);
                        break;
                    case 'c': {
                        const r = ranges.get(cmd);
                        if (!cmd.a2 || cmd.neg || (r && r.ended)) {
                            emit(cmd.text);
                        }
                        return 'delete';
                    }
                    case 'r':
                        try {
                            appendQueue += vfs.readFile(cmd.file, sh.cwd);
                        } catch (e) {
                            if (!(e instanceof FsError)) {
                                throw e;
                            }
                        }
                        break;
                    case 'w':
                        writeTo(cmd.file, ps + '\n');
                        break;
                    case 'q':
                        code = cmd.code;
                        return 'quit';
                    case 'Q':
                        code = cmd.code;
                        return 'quitSilent';
                    case 'n':
                        if (isLast()) {
                            return 'quit';
                        }
                        if (!quiet) {
                            emit(ps, psNl);
                        }
                        flushAppend();
                        readLine();
                        break;
                    case 'N': {
                        if (isLast()) {
                            return 'quit';
                        }
                        const before = ps;
                        flushAppend();
                        readLine();
                        ps = `${before}\n${ps}`;
                        break;
                    }
                    case 'h':
                        hold = ps;
                        break;
                    case 'H':
                        hold = `${hold}\n${ps}`;
                        break;
                    case 'g':
                        ps = hold;
                        break;
                    case 'G':
                        ps = `${ps}\n${hold}`;
                        break;
                    case 'x':
                        [ps, hold] = [hold, ps];
                        break;
                    case 'z':
                        ps = '';
                        break;
                    case 'F':
                        emit(unit.length === 1 ? unit[0].name : '-');
                        break;
                    case 'b': case 't': case 'T': {
                        const jump = cmd.c === 'b' || (cmd.c === 't' ? substituted : !substituted);
                        if (cmd.c !== 'b') {
                            substituted = false;
                        }
                        if (!jump) {
                            break;
                        }
                        if (!cmd.label) {
                            return 'end';
                        }
                        const target = labels.get(cmd.label);
                        return {jump: target};
                    }
                    default:
                        break;
                }
            }
            return null;
        };
        // Run from the top, following jumps (a jump goes to a label in any block).
        const runProgram = () => {
            let cmds = program;
            let start = 0;
            for (let guard = 0; ; guard++) {
                if (guard > 100000) {
                    throw new SedError('loop', 0);
                }
                const r = runList(cmds, start);
                if (r && typeof r === 'object') {
                    cmds = r.jump.cmds;
                    start = r.jump.idx + 1;
                    continue;
                }
                if (r === null && cmds !== program) {
                    // The end of a block reached by a jump: continue after the block in the program.
                    return 'end';
                }
                return r ?? 'end';
            }
        };
        let restart = false;
        try {
            while (restart || readLine()) {
                if (!restart) {
                    substituted = false;
                }
                restart = false;
                const r = runProgram();
                if (r === 'quitSilent') {
                    quitAll = true;
                    break;
                }
                if (r === 'restart') {
                    // D prints nothing; the rest of the pattern space starts a new cycle without reading a line.
                    flushAppend();
                    restart = true;
                    continue;
                }
                if (r !== 'delete' && !quiet) {
                    emit(ps, psNl);
                }
                flushAppend();
                if (r === 'quit') {
                    quitAll = true;
                    break;
                }
            }
        } catch (e) {
            if (!(e instanceof SedError)) {
                throw e;
            }
            ctx.err(`sed: ${e.message}\n`);
            return 4;
        }
        if (inPlace !== null) {
            const name = unit[0].name;
            if (inPlace !== '') {
                const backup = inPlace.includes('*') ? inPlace.replace(/\*/g, name.split('/').pop()) : name + inPlace;
                vfs.writeFile(backup, sh.cwd, unit[0].text);
            }
            vfs.writeFile(name, sh.cwd, out);
        } else {
            ctx.out(out);
        }
    }
    for (const [name, text] of writeFiles) {
        try {
            vfs.writeFile(name, sh.cwd, text);
        } catch (e) {
            if (!(e instanceof FsError) || e.code === 'EDQUOT') {
                throw e;
            }
            ctx.err(`sed: couldn't open file ${name}: ${ERRORS[e.code]}\n`);
            code = 4;
        }
    }
    return code;
};
