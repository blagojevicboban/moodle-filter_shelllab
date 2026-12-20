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
 * The awk command (a gawk 5.2 subset): patterns, actions, fields, arrays, functions, printf, getline and redirections.
 *
 * @module     filter_shelllab/engine/awk-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, max-depth, no-loop-func, no-nested-ternary */

import {FsError, ERRORS} from './vfs-lazy';
import {posixToJs} from './builtins_text-lazy';
import {formatOne, gFormat} from './printf-lazy';
import {strftime} from './builtins_sys-lazy';

/** A syntax error at a source position. */
class AwkSyntaxError extends Error {
    /**
     * @param {string} message
     * @param {number} pos offset in the program
     */
    constructor(message, pos) {
        super(message);
        this.pos = pos;
    }
}

/** A fatal run time error. */
class AwkFatal extends Error {}

/** Control flow signals. */
class Next {}
class Exit {
    /**
     * @param {number} code
     */
    constructor(code) {
        this.code = code;
    }
}
class Break {}
class Continue {}
class Return {
    /**
     * @param {*} value
     */
    constructor(value) {
        this.value = value;
    }
}

/** A string from input that may compare as a number (a "strnum"). */
class StrNum {
    /**
     * @param {string} s
     */
    constructor(s) {
        this.s = s;
        this.n = Number(s.trim());
    }
}

const KEYWORDS = new Set(['BEGIN', 'END', 'function', 'func', 'if', 'else', 'while', 'for', 'do', 'break', 'continue', 'next',
    'nextfile', 'exit', 'return', 'delete', 'getline', 'print', 'printf', 'in']);
const BUILTINS = new Set(['length', 'substr', 'index', 'split', 'sub', 'gsub', 'match', 'sprintf', 'toupper', 'tolower', 'int',
    'sqrt', 'exp', 'log', 'sin', 'cos', 'atan2', 'rand', 'srand', 'system', 'close', 'gensub', 'systime', 'strftime', 'fflush']);
const OPS = ['**=', '&&', '||', '==', '<=', '>=', '!=', '++', '--', '+=', '-=', '*=', '/=', '%=', '^=', '>>', '!~', '**',
    '{', '}', '(', ')', '[', ']', ';', ',', '+', '-', '*', '/', '%', '^', '!', '>', '<', '|', '?', ':', '~', '$', '='];

/**
 * Split the program into tokens.
 *
 * @param {string} src
 * @returns {Array<Object>}
 */
const lex = (src) => {
    const toks = [];
    let i = 0;
    const operand = () => {
        const t = toks[toks.length - 1];
        return t && (t.t === 'num' || t.t === 'str' || t.t === 'name' || t.t === 'builtin' && t.v === 'length' ||
            t.t === 'ere' || (t.t === 'op' && [')', ']', '$', '++', '--'].includes(t.v)));
    };
    while (i < src.length) {
        const c = src[i];
        if (c === '\\' && src[i + 1] === '\n') {
            i += 2;
            continue;
        }
        if (c === ' ' || c === '\t' || c === '\r') {
            i++;
            continue;
        }
        if (c === '#') {
            while (i < src.length && src[i] !== '\n') {
                i++;
            }
            continue;
        }
        if (c === '\n') {
            toks.push({t: 'nl', pos: i});
            i++;
            continue;
        }
        const num = /^(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/.exec(src.slice(i));
        if (num) {
            toks.push({t: 'num', v: Number(num[0]), pos: i});
            i += num[0].length;
            continue;
        }
        if (c === '"') {
            let s = '';
            let j = i + 1;
            while (j < src.length && src[j] !== '"') {
                if (src[j] === '\n') {
                    throw new AwkSyntaxError('unterminated string', j);
                }
                if (src[j] === '\\' && j + 1 < src.length) {
                    const n = src[j + 1];
                    const esc = {n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', '/': '/', a: '\x07', b: '\b', f: '\f', v: '\v'};
                    if (esc[n] !== undefined) {
                        s += esc[n];
                        j += 2;
                    } else if (/[0-7]/.test(n)) {
                        const m = /^[0-7]{1,3}/.exec(src.slice(j + 1));
                        s += String.fromCharCode(parseInt(m[0], 8));
                        j += 1 + m[0].length;
                    } else if (n === '\n') {
                        j += 2;
                    } else {
                        s += '\\' + n;
                        j += 2;
                    }
                    continue;
                }
                s += src[j++];
            }
            if (j >= src.length) {
                throw new AwkSyntaxError('unterminated string', src.length);
            }
            toks.push({t: 'str', v: s, pos: i});
            i = j + 1;
            continue;
        }
        if (c === '/' && !operand()) {
            let s = '';
            let j = i + 1;
            let inBracket = false;
            while (j < src.length && (src[j] !== '/' || inBracket)) {
                if (src[j] === '\n') {
                    throw new AwkSyntaxError('unterminated regexp', j);
                }
                if (src[j] === '\\' && j + 1 < src.length) {
                    s += src[j + 1] === '/' ? '/' : src[j] + src[j + 1];
                    j += 2;
                    continue;
                }
                if (src[j] === '[') {
                    inBracket = true;
                } else if (src[j] === ']') {
                    inBracket = false;
                }
                s += src[j++];
            }
            if (j >= src.length) {
                throw new AwkSyntaxError('unterminated regexp', src.length);
            }
            toks.push({t: 'ere', v: s, pos: i});
            i = j + 1;
            continue;
        }
        const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
        if (name) {
            const v = name[0];
            let t = 'name';
            if (KEYWORDS.has(v)) {
                t = 'kw';
            } else if (BUILTINS.has(v)) {
                t = 'builtin';
            } else if (src[i + v.length] === '(') {
                t = 'funcname';
            }
            toks.push({t, v, pos: i});
            i += v.length;
            continue;
        }
        const op = OPS.find((o) => src.startsWith(o, i));
        if (!op) {
            throw new AwkSyntaxError('invalid char', i);
        }
        toks.push({t: 'op', v: op, pos: i});
        i += op.length;
    }
    toks.push({t: 'eof', pos: src.length});
    return toks;
};

/**
 * Parse an awk program.
 *
 * @param {string} src
 * @returns {{items: Array, functions: Object}}
 */
const parse = (src) => {
    const toks = lex(src);
    let p = 0;
    const peek = (k = 0) => toks[p + k];
    const isOp = (v, k = 0) => peek(k).t === 'op' && peek(k).v === v;
    const isKw = (v) => peek().t === 'kw' && peek().v === v;
    const fail = (t = peek()) => {
        throw new AwkSyntaxError(t.t === 'eof' || t.t === 'nl' ? 'unexpected newline or end of string' : 'syntax error', t.pos);
    };
    const expectOp = (v) => {
        if (!isOp(v)) {
            fail();
        }
        p++;
    };
    const skipNl = () => {
        while (peek().t === 'nl') {
            p++;
        }
    };
    const skipTerms = () => {
        while (peek().t === 'nl' || isOp(';')) {
            p++;
        }
    };
    const functions = {};
    let noGt = 0;

    const startsExpr = (t) => ['num', 'str', 'ere', 'name', 'funcname', 'builtin'].includes(t.t) ||
        (t.t === 'op' && ['$', '!', '(', '-', '+', '++', '--'].includes(t.v)) || (t.t === 'kw' && t.v === 'getline');

    const lvalueOk = (e) => e.t === 'var' || e.t === 'field' || e.t === 'index';

    const primary = () => {
        const t = peek();
        if (t.t === 'num') {
            p++;
            return {t: 'num', v: t.v};
        }
        if (t.t === 'str') {
            p++;
            return {t: 'str', v: t.v};
        }
        if (t.t === 'ere') {
            p++;
            return {t: 'regex', src: t.v};
        }
        if (t.t === 'op' && t.v === '$') {
            p++;
            const e = incdec();
            return {t: 'field', e};
        }
        if (t.t === 'op' && (t.v === '++' || t.v === '--')) {
            p++;
            const e = incdec();
            if (!lvalueOk(e)) {
                fail(t);
            }
            return {t: 'preinc', op: t.v, e};
        }
        if (t.t === 'op' && t.v === '(') {
            p++;
            noGt++;
            const list = [expr()];
            while (isOp(',')) {
                p++;
                skipNl();
                list.push(expr());
            }
            noGt--;
            expectOp(')');
            if (list.length > 1) {
                if (peek().t === 'kw' && peek().v === 'in') {
                    p++;
                    const arr = peek();
                    if (arr.t !== 'name') {
                        fail();
                    }
                    p++;
                    return {t: 'in', keys: list, arr: arr.v};
                }
                return {t: 'group', list};
            }
            return {t: 'paren', e: list[0]};
        }
        if (t.t === 'op' && (t.v === '-' || t.v === '+' || t.v === '!')) {
            p++;
            const e = unaryOperand();
            return {t: 'unary', op: t.v, e};
        }
        if (t.t === 'kw' && t.v === 'getline') {
            p++;
            let target = null;
            if (peek().t === 'name' || isOp('$')) {
                target = incdec();
            }
            let file = null;
            if (isOp('<')) {
                p++;
                file = incdec();
            }
            return {t: 'getline', target, file};
        }
        if (t.t === 'funcname') {
            p++;
            expectOp('(');
            const args = [];
            if (!isOp(')')) {
                noGt++;
                args.push(expr());
                while (isOp(',')) {
                    p++;
                    skipNl();
                    args.push(expr());
                }
                noGt--;
            }
            expectOp(')');
            return {t: 'call', name: t.v, args};
        }
        if (t.t === 'builtin') {
            p++;
            const args = [];
            if (isOp('(')) {
                p++;
                if (!isOp(')')) {
                    noGt++;
                    args.push(expr());
                    while (isOp(',')) {
                        p++;
                        skipNl();
                        args.push(expr());
                    }
                    noGt--;
                }
                expectOp(')');
            } else if (t.v !== 'length') {
                fail();
            }
            return {t: 'builtin', name: t.v, args};
        }
        if (t.t === 'name') {
            p++;
            if (isOp('[')) {
                p++;
                const keys = [expr()];
                while (isOp(',')) {
                    p++;
                    keys.push(expr());
                }
                expectOp(']');
                return {t: 'index', name: t.v, keys};
            }
            return {t: 'var', name: t.v};
        }
        return fail();
    };
    const incdec = () => {
        const e = primary();
        if ((isOp('++') || isOp('--')) && lvalueOk(e)) {
            const op = peek().v;
            p++;
            return {t: 'postinc', op, e};
        }
        return e;
    };
    const power = () => {
        const base = incdec();
        if (isOp('^') || isOp('**')) {
            p++;
            const exp = unaryOperand();
            return {t: 'bin', op: '^', l: base, r: exp};
        }
        return base;
    };
    const unaryOperand = () => {
        if (isOp('-') || isOp('+') || isOp('!')) {
            const op = peek().v;
            p++;
            return {t: 'unary', op, e: unaryOperand()};
        }
        return power();
    };
    const mul = () => {
        let l = unaryOperand();
        while (isOp('*') || isOp('/') || isOp('%')) {
            const op = peek().v;
            p++;
            l = {t: 'bin', op, l, r: unaryOperand()};
        }
        return l;
    };
    const add = () => {
        let l = mul();
        while (isOp('+') || isOp('-')) {
            const op = peek().v;
            p++;
            l = {t: 'bin', op, l, r: mul()};
        }
        return l;
    };
    const concat = () => {
        let l = add();
        for (;;) {
            const t = peek();
            if (t.t === 'op' && t.v === '|' && peek(1).t === 'kw' && peek(1).v === 'getline') {
                p += 2;
                let target = null;
                if (peek().t === 'name' || isOp('$')) {
                    target = incdec();
                }
                l = {t: 'cmdgetline', cmd: l, target};
                continue;
            }
            if (!startsExpr(t) || (t.t === 'op' && ['-', '+', '!'].includes(t.v)) || (t.t === 'kw' && t.v === 'in')) {
                return l;
            }
            if (t.t === 'kw' && t.v === 'getline') {
                return l;
            }
            l = {t: 'concat', l, r: add()};
        }
    };
    const comparison = () => {
        const l = concat();
        const t = peek();
        if (t.t === 'op' && ['<', '<=', '!=', '==', '>=', '>'].includes(t.v) && !(t.v === '>' && noGtActive())) {
            p++;
            return {t: 'cmp', op: t.v, l, r: concat()};
        }
        return l;
    };
    // Inside print, '>' is redirection unless inside parentheses (noGt counts the open ones).
    let printDepth = -1;
    const noGtActive = () => printDepth === noGt;
    const match = () => {
        let l = comparison();
        while (isOp('~') || isOp('!~')) {
            const op = peek().v;
            p++;
            l = {t: 'match', neg: op === '!~', l, r: comparison()};
        }
        return l;
    };
    const inExpr = () => {
        let l = match();
        while (peek().t === 'kw' && peek().v === 'in') {
            p++;
            const arr = peek();
            if (arr.t !== 'name') {
                fail();
            }
            p++;
            l = {t: 'in', keys: [l], arr: arr.v};
        }
        return l;
    };
    const and = () => {
        let l = inExpr();
        while (isOp('&&')) {
            p++;
            skipNl();
            l = {t: 'and', l, r: inExpr()};
        }
        return l;
    };
    const or = () => {
        let l = and();
        while (isOp('||')) {
            p++;
            skipNl();
            l = {t: 'or', l, r: and()};
        }
        return l;
    };
    const ternary = () => {
        const c = or();
        if (isOp('?')) {
            p++;
            skipNl();
            const a = ternary();
            skipNl();
            expectOp(':');
            skipNl();
            return {t: 'cond', c, a, b: ternary()};
        }
        return c;
    };
    const expr = () => {
        const l = ternary();
        const t = peek();
        if (t.t === 'op' && ['=', '+=', '-=', '*=', '/=', '%=', '^=', '**='].includes(t.v)) {
            if (!lvalueOk(l)) {
                fail(t);
            }
            p++;
            skipNl();
            return {t: 'assign', op: t.v === '**=' ? '^=' : t.v, l, r: expr()};
        }
        return l;
    };

    const simpleOrBlock = () => {
        skipNl();
        return statement();
    };
    const endSimple = () => {
        if (isOp(';') || peek().t === 'nl') {
            p++;
            return;
        }
        if (isOp('}') || peek().t === 'eof') {
            return;
        }
        fail();
    };
    const printStatement = (kind) => {
        printDepth = noGt;
        let args = [];
        if (startsExpr(peek()) && !(isOp('>') || isOp('|'))) {
            args.push(expr());
            while (isOp(',')) {
                p++;
                skipNl();
                args.push(expr());
            }
        }
        printDepth = -1;
        if (args.length === 1 && args[0].t === 'group') {
            args = args[0].list;
        }
        let redir = null;
        if (isOp('>') || isOp('>>') || isOp('|')) {
            const op = peek().v;
            p++;
            redir = {op, e: concat()};
        }
        endSimple();
        return {t: kind, args, redir};
    };
    const statement = () => {
        const t = peek();
        if (isOp('{')) {
            p++;
            const body = statements();
            expectOp('}');
            return {t: 'block', body};
        }
        if (isOp(';')) {
            p++;
            return {t: 'block', body: []};
        }
        if (t.t === 'kw') {
            switch (t.v) {
                case 'if': {
                    p++;
                    expectOp('(');
                    const c = expr();
                    expectOp(')');
                    const a = simpleOrBlock();
                    const save = p;
                    skipTerms();
                    if (isKw('else')) {
                        p++;
                        return {t: 'if', c, a, b: simpleOrBlock()};
                    }
                    p = save;
                    return {t: 'if', c, a, b: null};
                }
                case 'while': {
                    p++;
                    expectOp('(');
                    const c = expr();
                    expectOp(')');
                    if (isOp(';')) {
                        p++;
                        return {t: 'while', c, body: {t: 'block', body: []}};
                    }
                    return {t: 'while', c, body: simpleOrBlock()};
                }
                case 'do': {
                    p++;
                    const body = simpleOrBlock();
                    skipTerms();
                    if (!isKw('while')) {
                        fail();
                    }
                    p++;
                    expectOp('(');
                    const c = expr();
                    expectOp(')');
                    endSimple();
                    return {t: 'do', c, body};
                }
                case 'for': {
                    p++;
                    expectOp('(');
                    if (peek().t === 'name' && peek(1).t === 'kw' && peek(1).v === 'in' && peek(2).t === 'name' && isOp(')', 3)) {
                        const v = peek().v;
                        const arr = peek(2).v;
                        p += 4;
                        return {t: 'forin', v, arr, body: simpleOrBlock()};
                    }
                    const init = isOp(';') ? null : expr();
                    expectOp(';');
                    skipNl();
                    const c = isOp(';') ? null : expr();
                    expectOp(';');
                    skipNl();
                    const step = isOp(')') ? null : expr();
                    expectOp(')');
                    if (isOp(';')) {
                        p++;
                        return {t: 'for', init, c, step, body: {t: 'block', body: []}};
                    }
                    return {t: 'for', init, c, step, body: simpleOrBlock()};
                }
                case 'break': case 'continue': case 'next': case 'nextfile':
                    p++;
                    endSimple();
                    return {t: t.v};
                case 'exit': case 'return': {
                    p++;
                    const e = startsExpr(peek()) ? expr() : null;
                    endSimple();
                    return {t: t.v, e};
                }
                case 'delete': {
                    p++;
                    const n = peek();
                    if (n.t !== 'name') {
                        fail();
                    }
                    p++;
                    let keys = null;
                    if (isOp('[')) {
                        p++;
                        keys = [expr()];
                        while (isOp(',')) {
                            p++;
                            keys.push(expr());
                        }
                        expectOp(']');
                    }
                    endSimple();
                    return {t: 'delete', name: n.v, keys};
                }
                case 'print': case 'printf':
                    p++;
                    return printStatement(t.v);
                case 'getline':
                    break;
                default:
                    fail();
            }
        }
        const e = expr();
        endSimple();
        return {t: 'expr', e};
    };
    const statements = () => {
        const list = [];
        skipTerms();
        while (!isOp('}') && peek().t !== 'eof') {
            list.push(statement());
            skipTerms();
        }
        return list;
    };
    const items = [];
    skipTerms();
    while (peek().t !== 'eof') {
        const t = peek();
        if (t.t === 'kw' && (t.v === 'function' || t.v === 'func')) {
            p++;
            const n = peek();
            if (n.t !== 'name' && n.t !== 'funcname') {
                fail();
            }
            p++;
            expectOp('(');
            const params = [];
            while (peek().t === 'name') {
                params.push(peek().v);
                p++;
                if (isOp(',')) {
                    p++;
                    skipNl();
                }
            }
            expectOp(')');
            skipNl();
            expectOp('{');
            const body = statements();
            expectOp('}');
            functions[n.v] = {params, body};
        } else if (t.t === 'kw' && (t.v === 'BEGIN' || t.v === 'END')) {
            p++;
            skipNl();
            if (!isOp('{')) {
                fail();
            }
            p++;
            const body = statements();
            expectOp('}');
            items.push({kind: t.v, body});
        } else {
            let pattern = null;
            let pattern2 = null;
            if (!isOp('{')) {
                pattern = expr();
                if (isOp(',')) {
                    p++;
                    skipNl();
                    pattern2 = expr();
                }
            }
            let body = null;
            if (isOp('{')) {
                p++;
                body = statements();
                expectOp('}');
            } else if (!(peek().t === 'nl' || isOp(';') || peek().t === 'eof')) {
                fail();
            }
            items.push({kind: 'main', pattern, pattern2, body, inRange: false});
        }
        skipTerms();
    }
    return {items, functions};
};

/**
 * Number value of a string like strtod (leading number, rest ignored).
 *
 * @param {string} s
 * @returns {number}
 */
const strToNum = (s) => {
    const m = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(s);
    if (m) {
        return Number(m[0]);
    }
    const inf = /^\s*([+-]?)(inf|nan)/i.exec(s);
    if (inf && /^\s*[+-]/.test(s)) {
        return inf[2].toLowerCase() === 'nan' ? NaN : (inf[1] === '-' ? -Infinity : Infinity);
    }
    return 0;
};

/**
 * Does an input string look like a number (strnum)?
 *
 * @param {string} s
 * @returns {boolean}
 */
const looksNumeric = (s) => /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(s);

/**
 * Wrap an input string: a strnum when it looks numeric.
 *
 * @param {string} s
 * @returns {string|StrNum}
 */
const input = (s) => (looksNumeric(s) ? new StrNum(s) : s);

/**
 * Text of a number with the given format (integers print as integers).
 *
 * @param {number} n
 * @param {string} fmt CONVFMT or OFMT
 * @returns {string}
 */
const numToStr = (n, fmt) => {
    if (Number.isInteger(n) && Math.abs(n) < 1e16) {
        return String(n);
    }
    if (isNaN(n)) {
        return n < 0 ? '-nan' : '+nan';
    }
    if (!isFinite(n)) {
        return n > 0 ? '+inf' : '-inf';
    }
    if (fmt === '%.6g') {
        return gFormat(n, 6, false, false);
    }
    return awkSprintf(fmt, [n]);
};

/**
 * The sprintf of awk.
 *
 * @param {string} format
 * @param {Array} args awk values
 * @returns {string}
 */
const awkSprintf = (format, args) => {
    let k = 0;
    const next = () => {
        if (k >= args.length) {
            throw new AwkFatal('not enough arguments to satisfy format string');
        }
        return args[k++];
    };
    return format.replace(/%([-+ #0]*)(\*|\d+)?(?:\.(\*|\d*))?([diouxXeEfFgGcs%])/g, (all, flags, width, prec, conv) => {
        if (conv === '%') {
            return '%';
        }
        const spec = {flags, width: 0, prec: null, conv: conv === 'i' ? 'd' : conv};
        if (width === '*') {
            const w = toNum(next());
            spec.width = Math.abs(w);
            if (w < 0) {
                spec.flags += '-';
            }
        } else if (width) {
            spec.width = Number(width);
        }
        if (prec !== undefined) {
            spec.prec = prec === '*' ? toNum(next()) : Number(prec || 0);
        }
        const v = next();
        if (conv === 'c') {
            const isNum = typeof v === 'number' || v instanceof StrNum;
            return formatOne(spec, isNum ? String.fromCodePoint(toNum(v)) : toStr(v));
        }
        if (conv === 's') {
            return formatOne(spec, toStr(v));
        }
        return formatOne(spec, toNum(v));
    });
};

/**
 * Number value of an awk value.
 *
 * @param {*} v
 * @returns {number}
 */
const toNum = (v) => {
    if (typeof v === 'number') {
        return v;
    }
    if (v instanceof StrNum) {
        return v.n;
    }
    if (v === undefined) {
        return 0;
    }
    return strToNum(String(v));
};

/**
 * String value of an awk value (numbers with CONVFMT).
 *
 * @param {*} v
 * @param {string} [fmt]
 * @returns {string}
 */
const toStr = (v, fmt = '%.6g') => {
    if (typeof v === 'number') {
        return numToStr(v, fmt);
    }
    if (v instanceof StrNum) {
        return v.s;
    }
    if (v === undefined) {
        return '';
    }
    return String(v);
};

/**
 * Truth of an awk value.
 *
 * @param {*} v
 * @returns {boolean}
 */
const toBool = (v) => {
    if (typeof v === 'number') {
        return v !== 0;
    }
    if (v instanceof StrNum) {
        return v.n !== 0;
    }
    return v !== undefined && v !== '';
};

/**
 * The awk command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
export const awk = (ctx) => {
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    const args = ctx.args;
    const assigns = [];
    let fs = null;
    let progSrc = null;
    let progName = 'cmd. line';
    let k = 0;
    for (; k < args.length; k++) {
        const a = args[k];
        if (a === '--') {
            k++;
            break;
        }
        if (a === '-F' || a === '-v' || a === '-f') {
            if (k + 1 >= args.length) {
                ctx.err(`awk: option requires an argument -- ${a[1]}\nUsage: awk [POSIX or GNU style options] -f progfile ` +
                    '[--] file ...\n');
                return 2;
            }
        }
        if (a.startsWith('-F')) {
            fs = a.length > 2 ? a.slice(2) : args[++k];
        } else if (a.startsWith('-v')) {
            assigns.push(a.length > 2 ? a.slice(2) : args[++k]);
        } else if (a.startsWith('-f')) {
            const name = a.length > 2 ? a.slice(2) : args[++k];
            try {
                progSrc = (progSrc ?? '') + vfs.readFile(name, sh.cwd) + '\n';
                progName = name;
            } catch (e) {
                if (!(e instanceof FsError)) {
                    throw e;
                }
                ctx.err(`awk: fatal: can't open source file \`${name}' for reading: ${ERRORS[e.code]}\n`);
                return 2;
            }
        } else if (a.startsWith('-') && a.length > 1) {
            ctx.err(`awk: not an option: ${a}\n`);
            return 2;
        } else {
            break;
        }
    }
    const rest = args.slice(k);
    if (progSrc === null) {
        if (!rest.length) {
            ctx.err('Usage: awk [POSIX or GNU style options] -f progfile [--] file ...\n' +
                "Usage: awk [POSIX or GNU style options] [--] 'program' file ...\n");
            return 2;
        }
        progSrc = rest.shift();
    }
    let program;
    try {
        program = parse(progSrc);
    } catch (e) {
        if (!(e instanceof AwkSyntaxError)) {
            throw e;
        }
        const before = progSrc.slice(0, e.pos);
        const lineNo = before.split('\n').length;
        const lineStart = before.lastIndexOf('\n') + 1;
        const line = progSrc.slice(lineStart).split('\n')[0];
        const col = e.pos - lineStart;
        ctx.err(`awk: ${progName}:${lineNo}: ${line}\nawk: ${progName}:${lineNo}: ${' '.repeat(col)}^ ${e.message}\n`);
        return 1;
    }

    // State.
    const globals = new Map();
    const arrays = new Map();
    const frames = [];
    let out = '';
    const flush = () => {
        if (out) {
            ctx.out(out);
            out = '';
        }
    };
    const files = new Map();
    const pipes = new Map();
    const readers = new Map();
    let record = '';
    let fields = null;
    let nf = 0;
    let exitCode = 0;
    let seed = 0;
    let prevSeed = 0;
    let randState = 0;
    const regexCache = new Map();

    const special = {NR: 0, FNR: 0, FILENAME: ''};
    globals.set('FS', fs === null ? ' ' : (fs === 't' ? '\t' : fs.replace(/\\t/g, '\t')));
    globals.set('OFS', ' ');
    globals.set('ORS', '\n');
    globals.set('RS', '\n');
    globals.set('SUBSEP', '\x1c');
    globals.set('CONVFMT', '%.6g');
    globals.set('OFMT', '%.6g');
    globals.set('RSTART', 0);
    globals.set('RLENGTH', -1);
    const environ = new Map(Object.entries(ctx.env).map(([a, b]) => [a, b]));
    arrays.set('ENVIRON', environ);
    const argv = new Map([['0', 'awk'], ...rest.map((a, i) => [String(i + 1), a])]);
    arrays.set('ARGV', argv);
    globals.set('ARGC', rest.length + 1);

    const regexOf = (v) => {
        const src = typeof v === 'object' && v && v.t === 'regex' ? v.src : toStr(v);
        let re = regexCache.get(src);
        if (!re) {
            try {
                re = new RegExp(posixToJs(src, true), 'u');
            } catch (e) {
                throw new AwkFatal(`invalid regexp: ${src}`);
            }
            regexCache.set(src, re);
        }
        return re;
    };
    const splitFields = (text, sep) => {
        if (sep === ' ') {
            const t = text.replace(/^[ \t\n]+|[ \t\n]+$/g, '');
            return t === '' ? [] : t.split(/[ \t\n]+/);
        }
        if (text === '') {
            return [];
        }
        if (sep.length === 1 && sep !== '\\') {
            return text.split(sep);
        }
        return text.split(new RegExp(posixToJs(sep, true), 'u'));
    };
    const ensureFields = () => {
        if (fields === null) {
            fields = splitFields(record, toStr(globals.get('FS')));
            nf = fields.length;
        }
    };
    const setRecord = (text) => {
        record = text;
        fields = null;
    };
    const rebuild = () => {
        record = fields.slice(0, nf).map((f) => toStr(f)).join(toStr(globals.get('OFS')));
    };
    const getField = (i) => {
        if (i < 0) {
            throw new AwkFatal(`attempt to access field ${i}`);
        }
        if (i === 0) {
            return input(record);
        }
        ensureFields();
        return i <= nf ? input(toStr(fields[i - 1])) : undefined;
    };
    const setField = (i, v) => {
        if (i === 0) {
            setRecord(toStr(v));
            return;
        }
        ensureFields();
        while (fields.length < i) {
            fields.push('');
        }
        fields[i - 1] = toStr(v);
        nf = Math.max(nf, i);
        rebuild();
    };
    const frame = () => frames[frames.length - 1];
    const getVar = (name) => {
        const f = frame();
        if (f && f.has(name)) {
            return f.get(name);
        }
        if (name === 'NF') {
            ensureFields();
            return nf;
        }
        if (name in special) {
            return special[name];
        }
        return globals.get(name);
    };
    const setVar = (name, v) => {
        const f = frame();
        if (f && f.has(name)) {
            f.set(name, v);
            return;
        }
        if (name === 'NF') {
            ensureFields();
            nf = Math.max(0, Math.trunc(toNum(v)));
            while (fields.length < nf) {
                fields.push('');
            }
            rebuild();
            return;
        }
        if (name in special) {
            special[name] = v;
            return;
        }
        globals.set(name, v);
    };
    const getArray = (name) => {
        const f = frame();
        if (f && f.has(name)) {
            let a = f.get(name);
            if (!(a instanceof Map)) {
                a = new Map();
                f.set(name, a);
            }
            return a;
        }
        let a = arrays.get(name);
        if (!a) {
            a = new Map();
            arrays.set(name, a);
        }
        return a;
    };
    const keyOf = (keys) => keys.map((e) => toStr(evaluate(e))).join(toStr(globals.get('SUBSEP')));

    const compare = (a, b) => {
        const numA = typeof a === 'number' || a instanceof StrNum || a === undefined;
        const numB = typeof b === 'number' || b instanceof StrNum || b === undefined;
        if (numA && numB) {
            return toNum(a) - toNum(b);
        }
        const x = toStr(a);
        const y = toStr(b);
        return x < y ? -1 : (x > y ? 1 : 0);
    };
    const assignTo = (lv, v) => {
        if (lv.t === 'var') {
            if (arrays.has(lv.name) && !(frame() && frame().has(lv.name))) {
                throw new AwkFatal(`attempt to use array \`${lv.name}' in a scalar context`);
            }
            setVar(lv.name, v);
        } else if (lv.t === 'field') {
            setField(Math.trunc(toNum(evaluate(lv.e))), v);
        } else {
            getArray(lv.name).set(keyOf(lv.keys), v);
        }
        return v;
    };
    const readLv = (lv) => {
        if (lv.t === 'var') {
            return getVar(lv.name);
        }
        if (lv.t === 'field') {
            return getField(Math.trunc(toNum(evaluate(lv.e))));
        }
        const a = getArray(lv.name);
        const key = keyOf(lv.keys);
        if (!a.has(key)) {
            a.set(key, undefined);
        }
        return a.get(key);
    };
    const arith = (op, a, b) => {
        const x = toNum(a);
        const y = toNum(b);
        switch (op) {
            case '+': return x + y;
            case '-': return x - y;
            case '*': return x * y;
            case '/':
                if (y === 0) {
                    throw new AwkFatal('division by zero attempted');
                }
                return x / y;
            case '%':
                if (y === 0) {
                    throw new AwkFatal('division by zero attempted in `%\'');
                }
                return x % y;
            case '^': return Math.pow(x, y);
            default: return 0;
        }
    };
    const rand = () => {
        randState = (randState * 1103515245 + 12345) % 2147483648;
        return randState / 2147483648;
    };

    // Input of the main loop.
    const inputs = [];
    let inputIndex = 0;
    let current = null;
    const nextOperand = () => {
        while (inputIndex < rest.length) {
            const a = rest[inputIndex++];
            const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(a);
            if (m) {
                setVar(m[1], input(m[2].replace(/\\n/g, '\n').replace(/\\t/g, '\t')));
                continue;
            }
            if (a === '') {
                continue;
            }
            return a;
        }
        return null;
    };
    const splitRecords = (text) => {
        const rs = toStr(globals.get('RS'));
        if (rs === '\n') {
            const parts = text.split('\n');
            if (parts[parts.length - 1] === '') {
                parts.pop();
            }
            return parts;
        }
        if (rs === '') {
            return text.replace(/^\n+/, '').split(/\n\n+/).map((r) => r.replace(/\n+$/, '')).filter((r) => r !== '');
        }
        const parts = rs.length === 1 ? text.split(rs) : text.split(new RegExp(posixToJs(rs, true), 'u'));
        if (parts[parts.length - 1] === '' || parts[parts.length - 1] === '\n') {
            parts.pop();
        }
        return parts;
    };
    let usedStdin = false;
    const openNext = () => {
        for (;;) {
            const name = nextOperand();
            if (name === null) {
                if (inputs.length || usedStdin || rest.some((a) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(a) && a !== '')) {
                    return false;
                }
                usedStdin = true;
                current = {name: '', records: splitRecords(ctx.stdin), pos: 0};
                inputs.push(current);
                special.FILENAME = '';
                special.FNR = 0;
                return true;
            }
            let text;
            if (name === '-' || name === '/dev/stdin') {
                text = ctx.stdin;
            } else {
                try {
                    const node = vfs.get(name, sh.cwd);
                    if (node.type === 'dir') {
                        ctx.err(`awk: warning: command line argument \`${name}' is a directory: skipped\n`);
                        continue;
                    }
                    text = vfs.readFile(name, sh.cwd);
                } catch (e) {
                    if (!(e instanceof FsError)) {
                        throw e;
                    }
                    flush();
                    throw new AwkFatal(`cannot open file \`${name}' for reading: ${ERRORS[e.code]}`);
                }
            }
            current = {name, records: splitRecords(text), pos: 0};
            inputs.push(current);
            special.FILENAME = name;
            special.FNR = 0;
            return true;
        }
    };
    const readRecord = () => {
        for (;;) {
            if (current && current.pos < current.records.length) {
                const r = current.records[current.pos++];
                special.NR = toNum(special.NR) + 1;
                special.FNR = toNum(special.FNR) + 1;
                return r;
            }
            if (!openNext()) {
                return null;
            }
        }
    };

    const output = (text, redir) => {
        if (!redir) {
            out += text;
            return;
        }
        const target = toStr(evaluate(redir.e));
        if (redir.op === '|') {
            pipes.set(target, (pipes.get(target) ?? '') + text);
            return;
        }
        if (target === '/dev/stdout' || target === '-') {
            out += text;
            return;
        }
        if (target === '/dev/stderr') {
            flush();
            ctx.err(text);
            return;
        }
        const append = files.has(target) || redir.op === '>>';
        try {
            vfs.writeFile(target, sh.cwd, text, append);
        } catch (e) {
            if (!(e instanceof FsError) || e.code === 'EDQUOT') {
                throw e;
            }
            throw new AwkFatal(`can't redirect to \`${target}' (${ERRORS[e.code]})`);
        }
        files.set(target, true);
    };
    const closePipe = (cmd) => {
        const text = pipes.get(cmd);
        pipes.delete(cmd);
        flush();
        return sh.runText(cmd, text, ctx.fds).status;
    };
    const getlineFrom = (src, isCmd) => {
        let r = readers.get(src);
        if (!r) {
            let text = '';
            if (isCmd) {
                flush();
                text = sh.runText(src, '', ctx.fds, true).out;
            } else {
                try {
                    text = src === '-' || src === '/dev/stdin' ? ctx.stdin : vfs.readFile(src, sh.cwd);
                } catch (e) {
                    if (!(e instanceof FsError)) {
                        throw e;
                    }
                    return -1;
                }
            }
            r = {records: splitRecords(text), pos: 0};
            readers.set(src, r);
        }
        if (r.pos >= r.records.length) {
            return null;
        }
        return r.records[r.pos++];
    };

    const builtin = (name, a) => {
        switch (name) {
            case 'length': {
                if (!a.length) {
                    return [...record].length;
                }
                const e = a[0];
                if (e.t === 'var' && (arrays.has(e.name) || (frame() && frame().get(e.name) instanceof Map))) {
                    return getArray(e.name).size;
                }
                return [...toStr(evaluate(e))].length;
            }
            case 'substr': {
                const s = [...toStr(evaluate(a[0]))];
                let m = toNum(evaluate(a[1]));
                m = isNaN(m) ? 1 : Math.round(m);
                let n = a.length > 2 ? toNum(evaluate(a[2])) : Infinity;
                n = isNaN(n) ? 0 : (n === Infinity ? n : Math.round(n));
                const start = Math.max(m, 1);
                const end = n === Infinity ? s.length + 1 : Math.min(m + n, s.length + 1);
                return end <= start ? '' : s.slice(start - 1, end - 1).join('');
            }
            case 'index': {
                const s = toStr(evaluate(a[0]));
                const t = toStr(evaluate(a[1]));
                const at = s.indexOf(t);
                return at < 0 ? 0 : [...s.slice(0, at)].length + 1;
            }
            case 'split': {
                const s = toStr(evaluate(a[0]));
                if (a[1].t !== 'var') {
                    throw new AwkFatal('split: second argument is not an array');
                }
                const arr = getArray(a[1].name);
                arr.clear();
                let parts;
                if (a.length > 2) {
                    const sep = a[2].t === 'regex' ? a[2] : evaluate(a[2]);
                    if (typeof sep === 'object' && sep && sep.t === 'regex') {
                        parts = s === '' ? [] : s.split(regexOf(sep));
                    } else {
                        parts = splitFields(s, toStr(sep));
                    }
                } else {
                    parts = splitFields(s, toStr(globals.get('FS')));
                }
                parts.forEach((part, i) => arr.set(String(i + 1), input(part)));
                return parts.length;
            }
            case 'sub': case 'gsub': {
                const re = regexOf(a[0].t === 'regex' ? a[0] : evaluate(a[0]));
                const repl = toStr(evaluate(a[1]));
                const target = a.length > 2 ? a[2] : {t: 'field', e: {t: 'num', v: 0}};
                const text = toStr(readLv(target));
                let count = 0;
                const g = new RegExp(re.source, re.flags + (name === 'gsub' ? 'g' : ''));
                const result = text.replace(g, (m) => {
                    count++;
                    let o = '';
                    for (let i = 0; i < repl.length; i++) {
                        if (repl[i] === '\\' && (repl[i + 1] === '&' || repl[i + 1] === '\\')) {
                            o += repl[i + 1];
                            i++;
                        } else if (repl[i] === '&') {
                            o += m;
                        } else {
                            o += repl[i];
                        }
                    }
                    return o;
                });
                if (count) {
                    assignTo(target, result);
                }
                return count;
            }
            case 'gensub': {
                const re = regexOf(a[0].t === 'regex' ? a[0] : evaluate(a[0]));
                const repl = toStr(evaluate(a[1]));
                const how = toStr(evaluate(a[2]));
                const text = a.length > 3 ? toStr(evaluate(a[3])) : record;
                const global = /^[gG]/.test(how);
                const nth = global ? 0 : Math.max(1, Math.trunc(toNum(how)));
                let count = 0;
                return text.replace(new RegExp(re.source, re.flags + 'g'), (...m) => {
                    count++;
                    if (!global && count !== nth) {
                        return m[0];
                    }
                    return repl.replace(/\\(\d)|\\&|&/g,
                        (x, d) => (d !== undefined ? (m[Number(d)] ?? '') : (x === '&' ? m[0] : '&')));
                });
            }
            case 'match': {
                const s = toStr(evaluate(a[0]));
                const re = regexOf(a[1].t === 'regex' ? a[1] : evaluate(a[1]));
                const m = re.exec(s);
                if (a.length > 2 && a[2].t === 'var') {
                    const arr = getArray(a[2].name);
                    arr.clear();
                    if (m) {
                        m.forEach((g, i) => {
                            if (g !== undefined) {
                                arr.set(String(i), input(g));
                            }
                        });
                    }
                }
                if (!m) {
                    globals.set('RSTART', 0);
                    globals.set('RLENGTH', -1);
                    return 0;
                }
                const start = [...s.slice(0, m.index)].length + 1;
                globals.set('RSTART', start);
                globals.set('RLENGTH', [...m[0]].length);
                return start;
            }
            case 'sprintf':
                if (!a.length) {
                    throw new AwkFatal('sprintf: no arguments');
                }
                return awkSprintf(toStr(evaluate(a[0])), a.slice(1).map(evaluate));
            case 'toupper': return toStr(evaluate(a[0])).toUpperCase();
            case 'tolower': return toStr(evaluate(a[0])).toLowerCase();
            case 'int': return Math.trunc(toNum(evaluate(a[0])));
            case 'sqrt': return Math.sqrt(toNum(evaluate(a[0])));
            case 'exp': return Math.exp(toNum(evaluate(a[0])));
            case 'log': return Math.log(toNum(evaluate(a[0])));
            case 'sin': return Math.sin(toNum(evaluate(a[0])));
            case 'cos': return Math.cos(toNum(evaluate(a[0])));
            case 'atan2': return Math.atan2(toNum(evaluate(a[0])), toNum(evaluate(a[1])));
            case 'rand': return rand();
            case 'srand': {
                prevSeed = seed;
                seed = a.length ? Math.trunc(toNum(evaluate(a[0]))) : sh.clock;
                randState = seed;
                return prevSeed;
            }
            case 'systime': return sh.clock;
            case 'strftime': {
                const fmt = a.length ? toStr(evaluate(a[0])) : '%a %b %e %H:%M:%S %Z %Y';
                const t = a.length > 1 ? toNum(evaluate(a[1])) : sh.clock;
                return strftime(Math.trunc(t), fmt);
            }
            case 'system': {
                flush();
                return sh.runText(toStr(evaluate(a[0])), '', ctx.fds).status;
            }
            case 'close': {
                const target = toStr(evaluate(a[0]));
                if (pipes.has(target)) {
                    return closePipe(target);
                }
                readers.delete(target);
                files.delete(target);
                return 0;
            }
            case 'fflush':
                flush();
                return 0;
            default:
                return undefined;
        }
    };

    const callFunction = (name, argExprs) => {
        const fn = program.functions[name];
        if (!fn) {
            throw new AwkFatal(`function \`${name}' not defined`);
        }
        if (frames.length > 200) {
            throw new AwkFatal('function call nesting too deep');
        }
        const f = new Map();
        fn.params.forEach((param, i) => {
            const e = argExprs[i];
            if (!e) {
                f.set(param, undefined);
                return;
            }
            if (e.t === 'var' && (arrays.has(e.name) || (frame() && frame().get(e.name) instanceof Map))) {
                f.set(param, getArray(e.name));
            } else {
                f.set(param, evaluate(e));
            }
        });
        frames.push(f);
        try {
            run(fn.body);
            return undefined;
        } catch (e) {
            if (e instanceof Return) {
                return e.value;
            }
            throw e;
        } finally {
            frames.pop();
        }
    };

    const evaluate = (e) => {
        switch (e.t) {
            case 'num': return e.v;
            case 'str': return e.v;
            case 'regex': return regexOf(e).test(record) ? 1 : 0;
            case 'paren': return evaluate(e.e);
            case 'group': return e.list.map((x) => toStr(evaluate(x))).join(toStr(globals.get('SUBSEP')));
            case 'var':
                if (arrays.has(e.name) && !(frame() && frame().has(e.name))) {
                    throw new AwkFatal(`attempt to use array \`${e.name}' in a scalar context`);
                }
                return getVar(e.name);
            case 'field': return getField(Math.trunc(toNum(evaluate(e.e))));
            case 'index': return readLv(e);
            case 'in': return getArray(e.arr).has(keyOf(e.keys)) ? 1 : 0;
            case 'assign': {
                if (e.op === '=') {
                    const v = evaluate(e.r);
                    return assignTo(e.l, v instanceof StrNum ? v : v);
                }
                const r = evaluate(e.r);
                return assignTo(e.l, arith(e.op[0], readLv(e.l), r));
            }
            case 'cond': return toBool(evaluate(e.c)) ? evaluate(e.a) : evaluate(e.b);
            case 'or': return toBool(evaluate(e.l)) || toBool(evaluate(e.r)) ? 1 : 0;
            case 'and': return toBool(evaluate(e.l)) && toBool(evaluate(e.r)) ? 1 : 0;
            case 'match': {
                const s = toStr(evaluate(e.l));
                const re = regexOf(e.r.t === 'regex' ? e.r : evaluate(e.r));
                return re.test(s) !== e.neg ? 1 : 0;
            }
            case 'cmp': {
                const d = compare(evaluate(e.l), evaluate(e.r));
                switch (e.op) {
                    case '<': return d < 0 ? 1 : 0;
                    case '<=': return d <= 0 ? 1 : 0;
                    case '>': return d > 0 ? 1 : 0;
                    case '>=': return d >= 0 ? 1 : 0;
                    case '==': return d === 0 ? 1 : 0;
                    default: return d !== 0 ? 1 : 0;
                }
            }
            case 'concat': return toStr(evaluate(e.l), toStr(globals.get('CONVFMT'))) +
                toStr(evaluate(e.r), toStr(globals.get('CONVFMT')));
            case 'bin': return arith(e.op, evaluate(e.l), evaluate(e.r));
            case 'unary': {
                const v = evaluate(e.e);
                if (e.op === '!') {
                    return toBool(v) ? 0 : 1;
                }
                return e.op === '-' ? -toNum(v) : toNum(v);
            }
            case 'preinc': {
                const v = toNum(readLv(e.e)) + (e.op === '++' ? 1 : -1);
                return assignTo(e.e, v);
            }
            case 'postinc': {
                const old = toNum(readLv(e.e));
                assignTo(e.e, old + (e.op === '++' ? 1 : -1));
                return old;
            }
            case 'call': return callFunction(e.name, e.args);
            case 'builtin': return builtin(e.name, e.args);
            case 'getline': {
                if (e.file) {
                    const line = getlineFrom(toStr(evaluate(e.file)), false);
                    if (line === -1) {
                        return -1;
                    }
                    if (line === null) {
                        return 0;
                    }
                    if (e.target) {
                        assignTo(e.target, input(line));
                    } else {
                        setRecord(line);
                    }
                    return 1;
                }
                const line = readRecord();
                if (line === null) {
                    return 0;
                }
                if (e.target) {
                    assignTo(e.target, input(line));
                } else {
                    setRecord(line);
                }
                return 1;
            }
            case 'cmdgetline': {
                const line = getlineFrom(toStr(evaluate(e.cmd)), true);
                if (line === null) {
                    return 0;
                }
                special.NR = toNum(special.NR) + 1;
                if (e.target) {
                    assignTo(e.target, input(line));
                } else {
                    setRecord(line);
                }
                return 1;
            }
            default:
                return undefined;
        }
    };

    const run = (stmts) => {
        for (const s of stmts) {
            sh.step();
            switch (s.t) {
                case 'block':
                    run(s.body);
                    break;
                case 'expr':
                    evaluate(s.e);
                    break;
                case 'print': {
                    const ofmt = toStr(globals.get('OFMT'));
                    const text = s.args.length ? s.args.map((a) => toStr(evaluate(a), ofmt)).join(toStr(globals.get('OFS')))
                        : record;
                    output(text + toStr(globals.get('ORS')), s.redir);
                    break;
                }
                case 'printf': {
                    if (!s.args.length) {
                        throw new AwkFatal('printf: no format');
                    }
                    const vals = s.args.map(evaluate);
                    output(awkSprintf(toStr(vals[0]), vals.slice(1)), s.redir);
                    break;
                }
                case 'if':
                    if (toBool(evaluate(s.c))) {
                        run([s.a]);
                    } else if (s.b) {
                        run([s.b]);
                    }
                    break;
                case 'while':
                    while (toBool(evaluate(s.c))) {
                        sh.step();
                        try {
                            run([s.body]);
                        } catch (e) {
                            if (e instanceof Break) {
                                break;
                            }
                            if (!(e instanceof Continue)) {
                                throw e;
                            }
                        }
                    }
                    break;
                case 'do':
                    do {
                        sh.step();
                        try {
                            run([s.body]);
                        } catch (e) {
                            if (e instanceof Break) {
                                break;
                            }
                            if (!(e instanceof Continue)) {
                                throw e;
                            }
                        }
                    } while (toBool(evaluate(s.c)));
                    break;
                case 'for':
                    if (s.init) {
                        evaluate(s.init);
                    }
                    while (!s.c || toBool(evaluate(s.c))) {
                        sh.step();
                        try {
                            run([s.body]);
                        } catch (e) {
                            if (e instanceof Break) {
                                break;
                            }
                            if (!(e instanceof Continue)) {
                                throw e;
                            }
                        }
                        if (s.step) {
                            evaluate(s.step);
                        }
                    }
                    break;
                case 'forin': {
                    const arr = getArray(s.arr);
                    for (const key of [...arr.keys()]) {
                        if (!arr.has(key)) {
                            continue;
                        }
                        sh.step();
                        assignTo({t: 'var', name: s.v}, input(key));
                        try {
                            run([s.body]);
                        } catch (e) {
                            if (e instanceof Break) {
                                break;
                            }
                            if (!(e instanceof Continue)) {
                                throw e;
                            }
                        }
                    }
                    break;
                }
                case 'break': throw new Break();
                case 'continue': throw new Continue();
                case 'next': throw new Next();
                case 'nextfile':
                    if (current) {
                        current.pos = current.records.length;
                    }
                    throw new Next();
                case 'exit': throw new Exit(s.e ? Math.trunc(toNum(evaluate(s.e))) : null);
                case 'return': throw new Return(s.e ? evaluate(s.e) : undefined);
                case 'delete':
                    if (s.keys) {
                        getArray(s.name).delete(keyOf(s.keys));
                    } else {
                        getArray(s.name).clear();
                    }
                    break;
                default:
                    break;
            }
        }
    };

    for (const a of assigns) {
        const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(a);
        if (!m) {
            ctx.err(`awk: fatal: \`${a}' is not a legal variable name\n`);
            return 2;
        }
        globals.set(m[1], input(m[2].replace(/\\n/g, '\n').replace(/\\t/g, '\t')));
    }

    const begins = program.items.filter((i) => i.kind === 'BEGIN');
    const ends = program.items.filter((i) => i.kind === 'END');
    const mains = program.items.filter((i) => i.kind === 'main');
    let exiting = false;
    try {
        try {
            for (const b of begins) {
                run(b.body);
            }
        } catch (e) {
            if (!(e instanceof Exit)) {
                throw e;
            }
            exiting = true;
            if (e.code !== null) {
                exitCode = e.code;
            }
        }
        if (!exiting && (mains.length || ends.length)) {
            try {
                for (let line = readRecord(); line !== null; line = readRecord()) {
                    setRecord(line);
                    try {
                        for (const item of mains) {
                            let ok;
                            if (item.pattern2) {
                                if (item.inRange) {
                                    ok = true;
                                    if (toBool(evaluate(item.pattern2))) {
                                        item.inRange = false;
                                    }
                                } else if (toBool(evaluate(item.pattern))) {
                                    ok = true;
                                    item.inRange = !toBool(evaluate(item.pattern2));
                                } else {
                                    ok = false;
                                }
                            } else {
                                ok = !item.pattern || toBool(evaluate(item.pattern));
                            }
                            if (!ok) {
                                continue;
                            }
                            if (item.body) {
                                run(item.body);
                            } else {
                                output(record + toStr(globals.get('ORS')), null);
                            }
                        }
                    } catch (e) {
                        if (!(e instanceof Next)) {
                            throw e;
                        }
                    }
                }
            } catch (e) {
                if (!(e instanceof Exit)) {
                    throw e;
                }
                exiting = true;
                if (e.code !== null) {
                    exitCode = e.code;
                }
            }
        }
        try {
            for (const end of ends) {
                run(end.body);
            }
        } catch (e) {
            if (!(e instanceof Exit)) {
                throw e;
            }
            if (e.code !== null) {
                exitCode = e.code;
            }
        }
    } catch (e) {
        if (e instanceof AwkFatal) {
            flush();
            const where = /division|not enough|function|array|attempt/.test(e.message) ? `${progName}:1: ` : '';
            ctx.err(`awk: ${where}fatal: ${e.message}\n`);
            return 2;
        }
        if (e instanceof Next) {
            flush();
            ctx.err('awk: fatal: `next\' used in BEGIN or END action\n');
            return 2;
        }
        throw e;
    }
    flush();
    for (const cmd of [...pipes.keys()]) {
        closePipe(cmd);
    }
    return exitCode;
};
