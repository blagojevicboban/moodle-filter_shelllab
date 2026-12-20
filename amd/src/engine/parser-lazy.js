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
 * Bash lexer and parser.
 *
 * A word is a list of parts: {t: 'lit', v, q} (q = quoted), {t: 'var', name, q, op?, arg?}, {t: 'tilde', v},
 * {t: 'cmd', src, q} (command substitution) and {t: 'arith', src, q}.
 * The tree: list -> andor -> pipeline -> command, where a command is simple, a compound command (if, while, until, for,
 * case, group, subshell, arith, cond) or a function definition.
 *
 * @module     filter_shelllab/engine/parser-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, max-depth, no-bitwise, no-nested-ternary */

/** A syntax error; incomplete is true when more input (a closing quote, fi, done) would fix it. */
export class ParseError extends Error {
    /**
     * @param {string} message bash style message
     * @param {boolean} [incomplete=false]
     * @param {number} [line] line of the error, from 1
     */
    constructor(message, incomplete = false, line = 1) {
        super(message);
        this.incomplete = incomplete;
        this.line = line;
    }
}

const OPERATORS = ['&>>', '<<<', '<<-', '&&', '||', ';;', '>>', '<<', '&>', '>&', '<&', '>|', '|', '&', ';', '<', '>',
    '(', ')', '\n'];

/**
 * The operator that starts at a position.
 *
 * @param {string} src
 * @param {number} at
 * @returns {string|undefined}
 */
const operatorAt = (src, at) => OPERATORS.find((o) => src.startsWith(o, at));

const META = new Set([' ', '\t', '\n', '|', '&', ';', '<', '>', '(', ')']);
const NAME = /^[A-Za-z_][A-Za-z0-9_]*/;
const PARAM_OPS = [':-', ':=', ':+', ':?', '##', '%%', '//', '^^', ',,', '-', '=', '+', '?', '#', '%', '/', '^', ',', ':'];
/** Words that start or end compound commands. */
export const RESERVED = new Set(['if', 'then', 'elif', 'else', 'fi', 'do', 'done', 'case', 'esac', 'while', 'until', 'for',
    'in', '{', '}', '!', '[[', ']]', 'function']);
const CLOSERS = new Set(['then', 'elif', 'else', 'fi', 'do', 'done', 'esac', '}']);

/**
 * Index of the parenthesis that closes an opening one, skipping quotes and escapes.
 *
 * @param {string} src
 * @param {number} i index right after the opening parenthesis
 * @param {number} [depth=1]
 * @returns {number} index of the closing parenthesis, -1 when there is none
 */
const findClose = (src, i, depth = 1) => {
    for (let j = i; j < src.length; j++) {
        const c = src[j];
        if (c === '\\') {
            j++;
        } else if (c === "'") {
            const k = src.indexOf("'", j + 1);
            if (k < 0) {
                return -1;
            }
            j = k;
        } else if (c === '"') {
            let k = j + 1;
            while (k < src.length && src[k] !== '"') {
                k += src[k] === '\\' ? 2 : 1;
            }
            if (k >= src.length) {
                return -1;
            }
            j = k;
        } else if (c === '(') {
            depth++;
        } else if (c === ')') {
            depth--;
            if (depth === 0) {
                return j;
            }
        }
    }
    return -1;
};

/**
 * Index of the brace that closes ${, skipping nested ${ }, quotes and escapes.
 *
 * @param {string} src
 * @param {number} i index right after ${
 * @returns {number}
 */
const findBrace = (src, i) => {
    let depth = 1;
    for (let j = i; j < src.length; j++) {
        const c = src[j];
        if (c === '\\') {
            j++;
        } else if (c === "'") {
            const k = src.indexOf("'", j + 1);
            if (k < 0) {
                return -1;
            }
            j = k;
        } else if (c === '$' && src[j + 1] === '{') {
            depth++;
            j++;
        } else if (c === '}') {
            depth--;
            if (depth === 0) {
                return j;
            }
        }
    }
    return -1;
};

/**
 * Parse the inside of ${...} into a var part.
 *
 * @param {string} body text between the braces
 * @param {boolean} quoted inside double quotes
 * @returns {Object}
 */
const paramPart = (body, quoted) => {
    if (body.startsWith('#') && body.length > 1 && /^#([A-Za-z_][A-Za-z0-9_]*|[0-9]+|[@*#?])$/.test(body)) {
        return {t: 'var', name: body.slice(1), q: quoted, op: 'length'};
    }
    const m = /^([A-Za-z_][A-Za-z0-9_]*|[0-9]+|[?#$@*!-])/.exec(body);
    if (!m) {
        throw new ParseError(`\${${body}}: bad substitution`);
    }
    const name = m[0];
    const rest = body.slice(name.length);
    if (rest === '') {
        return {t: 'var', name, q: quoted};
    }
    const op = PARAM_OPS.find((o) => rest.startsWith(o));
    if (!op) {
        throw new ParseError(`\${${body}}: bad substitution`);
    }
    const argText = rest.slice(op.length);
    if (op === '/' || op === '//') {
        const k = splitSlash(argText);
        return {t: 'var', name, q: quoted, op, arg: wordParts(argText.slice(0, k), quoted),
            rep: wordParts(k < argText.length ? argText.slice(k + 1) : '', quoted)};
    }
    if (op === ':') {
        return {t: 'var', name, q: quoted, op: 'substr', arg: argText};
    }
    return {t: 'var', name, q: quoted, op, arg: wordParts(argText, quoted)};
};

/**
 * Index of the first unescaped slash (pattern/replacement separator).
 *
 * @param {string} text
 * @returns {number}
 */
const splitSlash = (text) => {
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '\\') {
            i++;
        } else if (text[i] === '/') {
            return i;
        }
    }
    return text.length;
};

/**
 * Read a $ expansion at position i of the source.
 *
 * @param {string} src
 * @param {number} i index of the $
 * @param {boolean} quoted inside double quotes
 * @returns {{part: Object, end: number}}
 */
const readDollar = (src, i, quoted) => {
    const next = src[i + 1];
    if (next === '(' && src[i + 2] === '(') {
        const close = findClose(src, i + 3, 2);
        if (close < 0) {
            throw new ParseError("unexpected EOF while looking for matching `)'", true);
        }
        return {part: {t: 'arith', src: src.slice(i + 3, close - 1), q: quoted}, end: close + 1};
    }
    if (next === '(') {
        const close = findClose(src, i + 2);
        if (close < 0) {
            throw new ParseError("unexpected EOF while looking for matching `)'", true);
        }
        return {part: {t: 'cmd', src: src.slice(i + 2, close), q: quoted}, end: close + 1};
    }
    if (next === '{') {
        const close = findBrace(src, i + 2);
        if (close < 0) {
            throw new ParseError("unexpected EOF while looking for matching `}'", true);
        }
        return {part: paramPart(src.slice(i + 2, close), quoted), end: close + 1};
    }
    if (next !== undefined && /[?#$@*!0-9-]/.test(next)) {
        return {part: {t: 'var', name: next, q: quoted}, end: i + 2};
    }
    const m = NAME.exec(src.slice(i + 1));
    if (m) {
        return {part: {t: 'var', name: m[0], q: quoted}, end: i + 1 + m[0].length};
    }
    return {part: {t: 'lit', v: '$', q: quoted}, end: i + 1};
};

/**
 * Read a backtick command substitution.
 *
 * @param {string} src
 * @param {number} i index of the opening backtick
 * @param {boolean} quoted
 * @returns {{part: Object, end: number}}
 */
const readBacktick = (src, i, quoted) => {
    let inner = '';
    let j = i + 1;
    for (;;) {
        if (j >= src.length) {
            throw new ParseError('unexpected EOF while looking for matching ``\'', true);
        }
        const c = src[j];
        if (c === '`') {
            break;
        }
        if (c === '\\' && '$`\\'.includes(src[j + 1])) {
            inner += src[j + 1];
            j += 2;
            continue;
        }
        inner += c;
        j++;
    }
    return {part: {t: 'cmd', src: inner, q: quoted}, end: j + 1};
};

const ANSI = {a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', "'": "'",
    '"': '"', '?': '?'};

/**
 * Read $'...' (ANSI-C quoting).
 *
 * @param {string} src
 * @param {number} i index of the $
 * @returns {{text: string, end: number}}
 */
const readAnsi = (src, i) => {
    let text = '';
    let j = i + 2;
    for (;;) {
        if (j >= src.length) {
            throw new ParseError("unexpected EOF while looking for matching `''", true);
        }
        const c = src[j];
        if (c === "'") {
            break;
        }
        if (c === '\\') {
            const e = src[j + 1];
            const oct = /^[0-7]{1,3}/.exec(src.slice(j + 1));
            const hex = /^x([0-9a-fA-F]{1,2})/.exec(src.slice(j + 1));
            if (ANSI[e] !== undefined) {
                text += ANSI[e];
                j += 2;
            } else if (hex) {
                text += String.fromCharCode(parseInt(hex[1], 16));
                j += 1 + hex[0].length;
            } else if (oct) {
                text += String.fromCharCode(parseInt(oct[0], 8));
                j += 1 + oct[0].length;
            } else {
                text += c + (e ?? '');
                j += 2;
            }
            continue;
        }
        text += c;
        j++;
    }
    return {text, end: j + 1};
};

/**
 * Scan a word.
 *
 * @param {string} src
 * @param {number} i start
 * @param {Function} stop (char, index) => true where the word ends
 * @param {boolean} [tildeOk=true] a leading ~ is a tilde expansion
 * @returns {{parts: Object[], end: number}}
 */
const scanWord = (src, i, stop, tildeOk = true) => {
    const parts = [];
    let lit = '';
    let litQuoted = false;
    const flush = () => {
        if (lit !== '') {
            parts.push({t: 'lit', v: lit, q: litQuoted});
        }
        lit = '';
    };
    const add = (text, quoted) => {
        if (lit !== '' && litQuoted !== quoted) {
            flush();
        }
        litQuoted = quoted;
        lit += text;
    };
    const addPart = (part) => {
        if (part.t === 'lit') {
            add(part.v, part.q);
        } else {
            flush();
            parts.push(part);
        }
    };
    if (tildeOk && src[i] === '~') {
        const m = /^~([A-Za-z0-9_.-]*)/.exec(src.slice(i));
        const after = i + m[0].length;
        if (after >= src.length || src[after] === '/' || stop(src[after], after) || src[after] === ':') {
            parts.push({t: 'tilde', v: m[1]});
            i = after;
        }
    }
    while (i < src.length && !stop(src[i], i)) {
        const ch = src[i];
        if (ch === '\\') {
            if (i + 1 >= src.length) {
                add('\\', false);
                i++;
                continue;
            }
            if (src[i + 1] !== '\n') {
                add(src[i + 1], true);
            }
            i += 2;
        } else if (ch === "'") {
            const close = src.indexOf("'", i + 1);
            if (close < 0) {
                throw new ParseError("unexpected EOF while looking for matching `''", true);
            }
            add(src.slice(i + 1, close), true);
            if (close === i + 1) {
                flush();
                parts.push({t: 'lit', v: '', q: true});
            }
            i = close + 1;
        } else if (ch === '$' && src[i + 1] === "'") {
            const r = readAnsi(src, i);
            add(r.text, true);
            if (r.text === '') {
                flush();
                parts.push({t: 'lit', v: '', q: true});
            }
            i = r.end;
        } else if (ch === '"') {
            let j = i + 1;
            let any = false;
            for (;;) {
                if (j >= src.length) {
                    throw new ParseError('unexpected EOF while looking for matching `"\'', true);
                }
                const d = src[j];
                if (d === '"') {
                    break;
                }
                if (d === '\\' && j + 1 < src.length && '$`"\\\n'.includes(src[j + 1])) {
                    if (src[j + 1] !== '\n') {
                        add(src[j + 1], true);
                    }
                    j += 2;
                } else if (d === '$') {
                    const r = readDollar(src, j, true);
                    addPart(r.part);
                    j = r.end;
                } else if (d === '`') {
                    const r = readBacktick(src, j, true);
                    addPart(r.part);
                    j = r.end;
                } else {
                    add(d, true);
                    j++;
                }
                any = true;
            }
            if (!any) {
                flush();
                parts.push({t: 'lit', v: '', q: true});
            }
            i = j + 1;
        } else if (ch === '$') {
            const r = readDollar(src, i, false);
            addPart(r.part);
            i = r.end;
        } else if (ch === '`') {
            const r = readBacktick(src, i, false);
            addPart(r.part);
            i = r.end;
        } else {
            add(ch, false);
            i++;
        }
    }
    flush();
    return {parts, end: i};
};

/**
 * Parts of a text that is one word (the argument of ${x:-...}, a case pattern rebuilt from tokens).
 *
 * @param {string} text
 * @param {boolean} quoted inside double quotes: every literal is quoted
 * @returns {Object[]}
 */
export const wordParts = (text, quoted = false) => {
    const parts = scanWord(text, 0, () => false, !quoted).parts;
    return quoted ? parts.map((p) => (p.t === 'lit' ? Object.assign({}, p, {q: true}) : p)) : parts;
};

/**
 * Parts of the body of a here-document (or of an arithmetic expression): $ and ` expand, quotes are plain characters.
 *
 * @param {string} text
 * @returns {Object[]}
 */
export const heredocParts = (text) => {
    const parts = [];
    let lit = '';
    const flush = () => {
        if (lit !== '') {
            parts.push({t: 'lit', v: lit, q: true});
        }
        lit = '';
    };
    let i = 0;
    while (i < text.length) {
        const c = text[i];
        if (c === '\\' && '$`\\\n'.includes(text[i + 1] ?? '')) {
            if (text[i + 1] !== '\n') {
                lit += text[i + 1];
            }
            i += 2;
        } else if (c === '$') {
            const r = readDollar(text, i, true);
            if (r.part.t === 'lit') {
                lit += '$';
            } else {
                flush();
                parts.push(r.part);
            }
            i = r.end;
        } else if (c === '`') {
            const r = readBacktick(text, i, true);
            flush();
            parts.push(r.part);
            i = r.end;
        } else {
            lit += c;
            i++;
        }
    }
    flush();
    return parts;
};

/**
 * Split source text into tokens.
 *
 * @param {string} src
 * @param {Object} [options]
 * @param {boolean} [options.script=false] a missing here-document end is the end of the file, not incomplete input
 * @returns {Array<Object>} {type: 'word', parts, raw}, {type: 'op', v}, {type: 'io', fd} or {type: 'arith', src};
 *     every token has start, end and line
 */
export const tokenize = (src, options = {}) => {
    const newlines = [];
    for (let k = 0; k < src.length; k++) {
        if (src[k] === '\n') {
            newlines.push(k);
        }
    }
    const lineAt = (idx) => {
        let lo = 0;
        let hi = newlines.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (newlines[mid] < idx) {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        return lo + 1;
    };
    const tokens = [];
    const pending = [];
    let expectDelim = null;
    let i = 0;
    const readHeredocs = () => {
        for (const h of pending) {
            const lines = [];
            for (;;) {
                if (i >= src.length) {
                    if (options.script) {
                        break;
                    }
                    throw new ParseError('here-document not finished', true);
                }
                const nl = src.indexOf('\n', i);
                const line = src.slice(i, nl < 0 ? src.length : nl);
                i = nl < 0 ? src.length : nl + 1;
                const cmp = h.strip ? line.replace(/^\t+/, '') : line;
                if (cmp === h.delim) {
                    break;
                }
                lines.push(cmp);
            }
            const body = lines.map((l) => `${l}\n`).join('');
            h.token.heredoc = h.quoted ? {text: body} : {parts: heredocParts(body)};
        }
        pending.length = 0;
    };
    while (i < src.length) {
        const c = src[i];
        if (c === ' ' || c === '\t') {
            i++;
            continue;
        }
        if (c === '\\' && src[i + 1] === '\n') {
            i += 2;
            continue;
        }
        if (c === '#') {
            while (i < src.length && src[i] !== '\n') {
                i++;
            }
            continue;
        }
        if (src.startsWith('((', i)) {
            const close = findClose(src, i + 2, 2);
            if (close > 0 && src[close - 1] === ')') {
                tokens.push({type: 'arith', src: src.slice(i + 2, close - 1), start: i, end: close + 1, line: lineAt(i)});
                i = close + 1;
                continue;
            }
            if (close < 0 && findClose(src, i + 1) < 0) {
                throw new ParseError("unexpected EOF while looking for matching `)'", true);
            }
        }
        const op = operatorAt(src, i);
        if (op) {
            tokens.push({type: 'op', v: op, start: i, end: i + op.length, line: lineAt(i)});
            i += op.length;
            if (op === '<<' || op === '<<-') {
                expectDelim = op;
            }
            if (op === '\n' && pending.length) {
                readHeredocs();
            }
            continue;
        }
        const start = i;
        const {parts, end} = scanWord(src, i, (ch) => META.has(ch));
        i = end;
        const raw = src.slice(start, i);
        // A redirection number: digits right before < or >.
        if (/^[0-9]+$/.test(raw) && (src[i] === '<' || src[i] === '>')) {
            tokens.push({type: 'io', fd: Number(raw), start, end: i, line: lineAt(start)});
            continue;
        }
        const token = {type: 'word', parts, raw, start, end: i, line: lineAt(start)};
        tokens.push(token);
        if (expectDelim) {
            const delim = parts.map((p) => (p.t === 'lit' ? p.v : (p.t === 'var' ? `$${p.name}` : ''))).join('');
            pending.push({token, delim, strip: expectDelim === '<<-', quoted: parts.some((p) => p.q)});
            expectDelim = null;
        }
    }
    if (pending.length) {
        if (!options.script) {
            throw new ParseError('here-document not finished', true);
        }
        readHeredocs();
    }
    return tokens;
};

const REDIRECTS = new Set(['<', '>', '>>', '>|', '&>', '&>>', '>&', '<&', '<<', '<<-', '<<<']);
const COND_UNARY = new Set(['-e', '-a', '-f', '-d', '-r', '-w', '-x', '-s', '-L', '-h', '-z', '-n', '-b', '-c', '-p', '-S',
    '-g', '-u', '-k', '-O', '-G', '-N', '-t', '-v']);
const COND_BINARY = new Set(['==', '=', '!=', '=~', '<', '>', '-eq', '-ne', '-lt', '-le', '-gt', '-ge', '-nt', '-ot', '-ef']);

/**
 * Parse source text into a list.
 *
 * @param {string} src
 * @param {Object} [options]
 * @param {boolean} [options.script=false] see tokenize
 * @param {Object} [options.aliases] name => text, expanded in command position
 * @returns {Object} {type: 'list', items: [{node, background}]}
 */
export const parse = (src, options = {}) => {
    const tokens = tokenize(src, options);
    const aliases = options.aliases || {};
    let pos = 0;
    const peek = (k = 0) => tokens[pos + k];
    const isOp = (v, k = 0) => tokens[pos + k] && tokens[pos + k].type === 'op' && tokens[pos + k].v === v;
    const isWord = (v, k = 0) => {
        const t = tokens[pos + k];
        return !!t && t.type === 'word' && t.raw === v && t.parts.length === 1 && t.parts[0].t === 'lit' && !t.parts[0].q;
    };
    const lastLine = () => (tokens.length ? tokens[tokens.length - 1].line : 1);
    const unexpected = () => {
        const t = tokens[pos];
        if (!t) {
            return new ParseError('syntax error: unexpected end of file', true, lastLine());
        }
        let text = t.raw;
        if (t.type === 'op') {
            text = t.v === '\n' ? 'newline' : t.v;
        } else if (t.type === 'arith') {
            text = '((';
        } else if (t.type === 'io') {
            text = String(t.fd);
        }
        return new ParseError(`syntax error near unexpected token \`${text}'`, false, t.line);
    };
    const expectWord = (v) => {
        if (!isWord(v)) {
            throw unexpected();
        }
        pos++;
    };
    const skipNewlines = () => {
        while (isOp('\n')) {
            pos++;
        }
    };
    const expandAlias = (seen) => {
        const t = peek();
        if (!t || t.type !== 'word' || t.parts.length !== 1 || t.parts[0].t !== 'lit' || t.parts[0].q) {
            return;
        }
        const text = aliases[t.raw];
        if (text === undefined || seen.has(t.raw)) {
            return;
        }
        seen.add(t.raw);
        const repl = tokenize(text).map((x) => Object.assign(x, {line: t.line, start: t.start, end: t.end}));
        tokens.splice(pos, 1, ...repl);
        expandAlias(seen);
    };

    const redirect = (cmd) => {
        const t = peek();
        let fd = null;
        if (t.type === 'io') {
            fd = t.fd;
            pos++;
        }
        const op = peek();
        if (!op || op.type !== 'op' || !REDIRECTS.has(op.v)) {
            throw unexpected();
        }
        pos++;
        const target = peek();
        if (!target || target.type !== 'word') {
            throw unexpected();
        }
        pos++;
        cmd.redirs.push({fd, op: op.v, target});
    };
    const isRedirect = () => {
        const t = peek();
        return !!t && (t.type === 'io' || (t.type === 'op' && REDIRECTS.has(t.v)));
    };
    const trailingRedirects = (node) => {
        node.redirs = node.redirs || [];
        while (isRedirect()) {
            redirect(node);
        }
        return node;
    };

    const simple = () => {
        const cmd = {type: 'simple', assigns: [], words: [], redirs: [], line: peek() ? peek().line : 1};
        for (;;) {
            const t = peek();
            if (!t) {
                break;
            }
            if (isRedirect()) {
                redirect(cmd);
                continue;
            }
            if (t.type !== 'word') {
                break;
            }
            const m = /^([A-Za-z_][A-Za-z0-9_]*)(\+?)=/.exec(t.raw);
            if (cmd.words.length === 0 && m && t.parts[0] && t.parts[0].t === 'lit' && !t.parts[0].q &&
                    t.parts[0].v.startsWith(m[0])) {
                const parts = t.parts.slice();
                parts[0] = Object.assign({}, parts[0], {v: parts[0].v.slice(m[0].length)});
                if (parts[0].v === '') {
                    parts.shift();
                }
                // A tilde right after = expands, as in bash.
                if (parts[0] && parts[0].t === 'lit' && !parts[0].q && /^~[A-Za-z0-9_.-]*(\/|$)/.test(parts[0].v)) {
                    const tm = /^~([A-Za-z0-9_.-]*)/.exec(parts[0].v);
                    const rest = parts[0].v.slice(tm[0].length);
                    parts.splice(0, 1, {t: 'tilde', v: tm[1]}, ...(rest ? [{t: 'lit', v: rest, q: false}] : []));
                }
                cmd.assigns.push({name: m[1], append: m[2] === '+', word: {type: 'word', parts, raw: t.raw.slice(m[0].length)}});
                if (isOp('(', 1) && t.end === peek(1).start && parts.length === 0) {
                    throw new ParseError('arrays are not supported in ShellLab', false, t.line);
                }
            } else {
                cmd.words.push(t);
            }
            pos++;
        }
        if (cmd.words.length === 0 && cmd.assigns.length === 0 && cmd.redirs.length === 0) {
            throw unexpected();
        }
        return cmd;
    };

    /**
     * Parse commands until a reserved closing word, ) or ;; (not consumed).
     *
     * @param {Set<string>} stops reserved words that end the list
     * @returns {Object}
     */
    const list = (stops) => {
        const items = [];
        skipNewlines();
        for (;;) {
            const t = peek();
            if (!t || isOp(')') || isOp(';;') || (t.type === 'word' && [...stops].some((s) => isWord(s)))) {
                break;
            }
            const node = andor();
            let background = false;
            if (isOp('&')) {
                background = true;
                pos++;
            } else if (isOp(';') || isOp('\n')) {
                pos++;
            } else if (peek() && !isOp(')') && !isOp(';;') && !(peek().type === 'word' && [...stops].some((s) => isWord(s)))) {
                throw unexpected();
            }
            items.push({node, background});
            skipNewlines();
        }
        return {type: 'list', items};
    };
    const nonEmpty = (l) => {
        if (!l.items.length) {
            throw unexpected();
        }
        return l;
    };

    const ifClause = () => {
        const line = peek().line;
        pos++;
        const clauses = [];
        let elseBody = null;
        const cond = nonEmpty(list(new Set(['then'])));
        expectWord('then');
        const body = nonEmpty(list(new Set(['elif', 'else', 'fi'])));
        clauses.push({cond, body});
        for (;;) {
            if (isWord('elif')) {
                pos++;
                const c = nonEmpty(list(new Set(['then'])));
                expectWord('then');
                const b = nonEmpty(list(new Set(['elif', 'else', 'fi'])));
                clauses.push({cond: c, body: b});
            } else if (isWord('else')) {
                pos++;
                elseBody = nonEmpty(list(new Set(['fi'])));
            } else {
                break;
            }
        }
        expectWord('fi');
        return {type: 'if', clauses, elseBody, line};
    };

    const doGroup = () => {
        skipNewlines();
        expectWord('do');
        const body = nonEmpty(list(new Set(['done'])));
        expectWord('done');
        return body;
    };

    const whileClause = () => {
        const line = peek().line;
        const until = peek().raw === 'until';
        pos++;
        const cond = nonEmpty(list(new Set(['do'])));
        const body = doGroup();
        return {type: 'while', until, cond, body, line};
    };

    const forClause = () => {
        const line = peek().line;
        pos++;
        const t = peek();
        if (t && t.type === 'arith') {
            pos++;
            const pieces = t.src.split(';');
            if (pieces.length !== 3) {
                throw new ParseError("syntax error: arithmetic expression required", false, t.line);
            }
            if (isOp(';')) {
                pos++;
            }
            skipNewlines();
            let body;
            if (isWord('{')) {
                body = {type: 'list', items: [{node: wrap(group()), background: false}]};
            } else {
                body = doGroup();
            }
            return {type: 'arithfor', init: pieces[0], cond: pieces[1], step: pieces[2], body, line};
        }
        if (!t || t.type !== 'word' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(t.raw)) {
            throw unexpected();
        }
        pos++;
        let words = null;
        skipNewlines();
        if (isWord('in')) {
            pos++;
            words = [];
            while (peek() && peek().type === 'word') {
                words.push(peek());
                pos++;
            }
            if (isOp(';') || isOp('\n')) {
                pos++;
            } else {
                throw unexpected();
            }
        } else if (isOp(';')) {
            pos++;
        }
        const body = doGroup();
        return {type: 'for', name: t.raw, words, body, line};
    };

    const caseClause = () => {
        const line = peek().line;
        pos++;
        const word = peek();
        if (!word || word.type !== 'word') {
            throw unexpected();
        }
        pos++;
        skipNewlines();
        expectWord('in');
        skipNewlines();
        const items = [];
        while (!isWord('esac')) {
            if (!peek()) {
                throw unexpected();
            }
            if (isOp('(')) {
                pos++;
            }
            const patterns = [];
            for (;;) {
                const p = peek();
                if (!p || p.type !== 'word') {
                    throw unexpected();
                }
                patterns.push(p);
                pos++;
                if (isOp('|')) {
                    pos++;
                    continue;
                }
                break;
            }
            if (!isOp(')')) {
                throw unexpected();
            }
            pos++;
            const body = list(new Set(['esac']));
            items.push({patterns, body});
            if (isOp(';;')) {
                pos++;
                skipNewlines();
            } else if (!isWord('esac')) {
                throw unexpected();
            }
        }
        pos++;
        return {type: 'case', word, items, line};
    };

    const group = () => {
        const line = peek().line;
        pos++;
        const body = nonEmpty(list(new Set(['}'])));
        expectWord('}');
        return {type: 'group', body, line};
    };

    const condExpr = () => {
        const line = peek().line;
        pos++;
        const items = [];
        while (!isWord(']]')) {
            const t = peek();
            if (!t) {
                throw new ParseError("unexpected EOF while looking for `]]'", true, lastLine());
            }
            if (t.type === 'op' && t.v === '\n') {
                pos++;
                continue;
            }
            if (t.type === 'word' && t.raw === '=~') {
                items.push({word: t});
                pos++;
                // The regular expression: adjacent tokens, ( ) | literal.
                const first = peek();
                if (!first || first.type === 'op' && first.v === '\n') {
                    throw unexpected();
                }
                let last = first;
                let k = pos + 1;
                while (tokens[k] && tokens[k].start === last.end && !(tokens[k].type === 'word' && tokens[k].raw === ']]')) {
                    last = tokens[k];
                    k++;
                }
                const text = src.slice(first.start, last.end);
                items.push({word: {type: 'word', parts: scanWord(text, 0, () => false, false).parts, raw: text}, regex: true});
                pos = k;
                continue;
            }
            if (t.type === 'op' && ['&&', '||', '(', ')', '<', '>'].includes(t.v)) {
                items.push({op: t.v});
            } else if (t.type === 'word') {
                items.push(t.raw === '!' && t.parts[0] && !t.parts[0].q ? {op: '!'} : {word: t});
            } else {
                throw unexpected();
            }
            pos++;
        }
        pos++;
        let k = 0;
        const fail = () => new ParseError('syntax error in conditional expression', false, line);
        const orE = () => {
            let left = andE();
            while (items[k] && items[k].op === '||') {
                k++;
                left = {t: 'or', a: left, b: andE()};
            }
            return left;
        };
        const andE = () => {
            let left = notE();
            while (items[k] && items[k].op === '&&') {
                k++;
                left = {t: 'and', a: left, b: notE()};
            }
            return left;
        };
        const notE = () => {
            if (items[k] && items[k].op === '!') {
                k++;
                return {t: 'not', a: notE()};
            }
            return prim();
        };
        const opText = (it) => (it ? (it.op ?? (it.word ? it.word.raw : null)) : null);
        const prim = () => {
            const it = items[k];
            if (!it) {
                throw fail();
            }
            if (it.op === '(') {
                k++;
                const e = orE();
                if (!items[k] || items[k].op !== ')') {
                    throw fail();
                }
                k++;
                return e;
            }
            if (it.word && COND_UNARY.has(it.word.raw) && items[k + 1] && items[k + 1].word &&
                    !COND_BINARY.has(opText(items[k + 2]) ?? '')) {
                k += 2;
                return {t: 'unary', op: it.word.raw, a: items[k - 1].word};
            }
            if (!it.word) {
                throw fail();
            }
            const next = opText(items[k + 1]);
            if (next !== null && COND_BINARY.has(next) && items[k + 1].word !== undefined || next === '<' || next === '>') {
                const right = items[k + 2];
                if (!right || !right.word) {
                    throw fail();
                }
                k += 3;
                return {t: 'binary', op: next, a: it.word, b: right.word, regex: !!right.regex};
            }
            k++;
            return {t: 'string', a: it.word};
        };
        const expr = orE();
        if (k !== items.length) {
            throw fail();
        }
        return {type: 'cond', expr, line};
    };

    const funcDef = (name, line) => {
        skipNewlines();
        const body = command();
        if (!['group', 'subshell', 'if', 'while', 'for', 'case', 'arithfor'].includes(body.type)) {
            throw unexpected();
        }
        return {type: 'funcdef', name, body, line};
    };

    const wrap = (node) => ({type: 'pipeline', bang: false, commands: [node]});

    const command = () => {
        expandAlias(new Set());
        const t = peek();
        if (!t) {
            throw unexpected();
        }
        if (t.type === 'arith') {
            pos++;
            return trailingRedirects({type: 'arith', src: t.src, line: t.line});
        }
        if (t.type === 'op' && t.v === '(') {
            pos++;
            const body = nonEmpty(list(new Set()));
            if (!isOp(')')) {
                throw unexpected();
            }
            pos++;
            return trailingRedirects({type: 'subshell', body, line: t.line});
        }
        if (t.type === 'word') {
            if (isWord('if')) {
                return trailingRedirects(ifClause());
            }
            if (isWord('while') || isWord('until')) {
                return trailingRedirects(whileClause());
            }
            if (isWord('for')) {
                return trailingRedirects(forClause());
            }
            if (isWord('case')) {
                return trailingRedirects(caseClause());
            }
            if (isWord('{')) {
                return trailingRedirects(group());
            }
            if (isWord('[[')) {
                return trailingRedirects(condExpr());
            }
            if (isWord('function')) {
                pos++;
                const n = peek();
                if (!n || n.type !== 'word') {
                    throw unexpected();
                }
                pos++;
                if (isOp('(') && isOp(')', 1)) {
                    pos += 2;
                }
                return funcDef(n.raw, n.line);
            }
            if (CLOSERS.has(t.raw) && t.parts.length === 1 && !t.parts[0].q) {
                throw unexpected();
            }
            if (/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(t.raw) && isOp('(', 1) && isOp(')', 2)) {
                pos += 3;
                return funcDef(t.raw, t.line);
            }
        }
        return simple();
    };

    const pipeline = () => {
        let bang = false;
        if (isWord('!')) {
            bang = true;
            pos++;
        }
        const commands = [command()];
        while (isOp('|')) {
            pos++;
            skipNewlines();
            commands.push(command());
        }
        return {type: 'pipeline', bang, commands};
    };

    const andor = () => {
        const first = pipeline();
        const rest = [];
        while (isOp('&&') || isOp('||')) {
            const op = peek().v;
            pos++;
            skipNewlines();
            rest.push({op, pipeline: pipeline()});
        }
        return {type: 'andor', first, rest};
    };

    const result = list(new Set());
    if (pos < tokens.length) {
        throw unexpected();
    }
    return result;
};

/**
 * Does the text of a word contain unquoted glob characters?
 *
 * @param {Object} word
 * @returns {boolean}
 */
export const hasGlob = (word) => word.parts.some((p) => p.t === 'lit' && !p.q && /[*?[]/.test(p.v));
