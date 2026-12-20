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
 * Shell arithmetic ($((...)), ((...)), let, for ((;;))) with 64-bit integers as in bash.
 *
 * @module     filter_shelllab/engine/arith-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-bitwise, no-loop-func */

/** An arithmetic error; token is the rest of the expression where it happened. */
export class ArithError extends Error {
    /**
     * @param {string} message
     * @param {string} token
     */
    constructor(message, token) {
        super(message);
        this.token = token;
    }
}

const wrap = (n) => BigInt.asIntN(64, n);

const OPS = ['<<=', '>>=', '**', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=',
    '&=', '^=', '|=', '+', '-', '*', '/', '%', '<', '>', '!', '~', '&', '^', '|', '?', ':', '=', '(', ')', ','];

/**
 * Split an expression into tokens.
 *
 * @param {string} src
 * @returns {Array<{t: string, v: string, at: number}>}
 */
const lex = (src) => {
    const out = [];
    let i = 0;
    while (i < src.length) {
        const c = src[i];
        if (/\s/.test(c)) {
            i++;
            continue;
        }
        const num = /^(0[xX][0-9a-fA-F]+|[0-9]+#[0-9a-zA-Z@_]+|[0-9]+)/.exec(src.slice(i));
        if (num) {
            out.push({t: 'num', v: num[0], at: i});
            i += num[0].length;
            continue;
        }
        const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
        if (name) {
            out.push({t: 'name', v: name[0], at: i});
            i += name[0].length;
            continue;
        }
        const op = OPS.find((o) => src.startsWith(o, i));
        if (!op) {
            throw new ArithError('syntax error: invalid arithmetic operator', src.slice(i));
        }
        out.push({t: 'op', v: op, at: i});
        i += op.length;
    }
    return out;
};

/**
 * Value of a number literal.
 *
 * @param {string} text
 * @param {string} rest error token
 * @returns {bigint}
 */
const numberValue = (text, rest) => {
    if (/^0[xX]/.test(text)) {
        return wrap(BigInt(text));
    }
    const based = /^([0-9]+)#(.+)$/.exec(text);
    if (based) {
        const base = Number(based[1]);
        if (base < 2 || base > 64) {
            throw new ArithError('invalid arithmetic base', rest);
        }
        let n = 0n;
        for (const ch of based[2]) {
            let d;
            if (/[0-9]/.test(ch)) {
                d = ch.charCodeAt(0) - 48;
            } else if (/[a-z]/.test(ch)) {
                d = ch.charCodeAt(0) - 87;
            } else if (/[A-Z]/.test(ch)) {
                d = base <= 36 ? ch.charCodeAt(0) - 55 : ch.charCodeAt(0) - 29;
            } else {
                d = ch === '@' ? 62 : 63;
            }
            if (d >= base) {
                throw new ArithError('value too great for base', rest);
            }
            n = n * BigInt(base) + BigInt(d);
        }
        return wrap(n);
    }
    if (text.length > 1 && text[0] === '0') {
        if (/[89]/.test(text)) {
            throw new ArithError('value too great for base', rest);
        }
        return wrap(BigInt(`0o${text.slice(1)}`));
    }
    return wrap(BigInt(text));
};

/**
 * Evaluate an arithmetic expression.
 *
 * @param {string} src the expression (parameters already expanded)
 * @param {{get: Function, set: Function}} vars get(name) => string, set(name, string)
 * @param {number} [depth=0] recursion depth of variable values that are expressions
 * @returns {bigint}
 */
export const evaluate = (src, vars, depth = 0) => {
    if (depth > 100) {
        throw new ArithError('expression recursion level exceeded', src);
    }
    const toks = lex(src);
    let p = 0;
    const rest = () => (p < toks.length ? src.slice(toks[p].at) : '');
    const peekOp = (v) => p < toks.length && toks[p].t === 'op' && toks[p].v === v;
    const varValue = (name, live) => {
        if (!live) {
            return 0n;
        }
        const raw = vars.get(name).trim();
        if (raw === '') {
            return 0n;
        }
        return evaluate(raw, vars, depth + 1);
    };
    // Each parse function takes live: false while parsing a branch that is not evaluated (&&, ||, ?:).
    const assignOps = ['=', '+=', '-=', '*=', '/=', '%=', '<<=', '>>=', '&=', '^=', '|='];
    const binary = (op, a, b, live, at = rest()) => {
        if (!live) {
            return 0n;
        }
        switch (op) {
            case '+': return wrap(a + b);
            case '-': return wrap(a - b);
            case '*': return wrap(a * b);
            case '/':
            case '%':
                if (b === 0n) {
                    throw new ArithError('division by 0', at);
                }
                return wrap(op === '/' ? a / b : a % b);
            case '**':
                if (b < 0n) {
                    throw new ArithError('exponent less than 0', at);
                }
                return wrap(a ** b);
            case '<<': return wrap(a << (b & 63n));
            case '>>': return wrap(a >> (b & 63n));
            case '<': return a < b ? 1n : 0n;
            case '>': return a > b ? 1n : 0n;
            case '<=': return a <= b ? 1n : 0n;
            case '>=': return a >= b ? 1n : 0n;
            case '==': return a === b ? 1n : 0n;
            case '!=': return a !== b ? 1n : 0n;
            case '&': return wrap(a & b);
            case '^': return wrap(a ^ b);
            case '|': return wrap(a | b);
            default: return 0n;
        }
    };
    const LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'],
        ['*', '/', '%']];

    const comma = (live) => {
        let v = assign(live);
        while (peekOp(',')) {
            p++;
            v = assign(live);
        }
        return v;
    };
    const assign = (live) => {
        const t = toks[p];
        const next = toks[p + 1];
        if (t && t.t === 'name' && next && next.t === 'op' && assignOps.includes(next.v)) {
            p += 2;
            const v = assign(live);
            if (!live) {
                return 0n;
            }
            let result = v;
            if (next.v !== '=') {
                result = binary(next.v.slice(0, -1), varValue(t.v, live), v, live);
            }
            vars.set(t.v, String(result));
            return result;
        }
        return ternary(live);
    };
    const ternary = (live) => {
        const c = level(0, live);
        if (!peekOp('?')) {
            return c;
        }
        p++;
        const a = assign(live && c !== 0n);
        if (!peekOp(':')) {
            throw new ArithError("`:' expected for conditional expression", rest());
        }
        p++;
        const b = assign(live && c === 0n);
        return c !== 0n ? a : b;
    };
    const level = (n, live) => {
        if (n >= LEVELS.length) {
            return power(live);
        }
        let a = level(n + 1, live);
        while (p < toks.length && toks[p].t === 'op' && LEVELS[n].includes(toks[p].v)) {
            const op = toks[p].v;
            p++;
            if (op === '&&') {
                const b = level(n + 1, live && a !== 0n);
                a = live && a !== 0n && b !== 0n ? 1n : 0n;
            } else if (op === '||') {
                const b = level(n + 1, live && a === 0n);
                a = live && (a !== 0n || b !== 0n) ? 1n : 0n;
            } else {
                const at = p < toks.length ? src.slice(toks[p].at) : '';
                const b = level(n + 1, live);
                a = binary(op, a, b, live, at);
            }
        }
        return a;
    };
    const power = (live) => {
        const a = unary(live);
        if (peekOp('**')) {
            p++;
            const at = p < toks.length ? src.slice(toks[p].at) : '';
            const b = power(live);
            return binary('**', a, b, live, at);
        }
        return a;
    };
    const unary = (live) => {
        const t = toks[p];
        if (!t) {
            throw new ArithError('syntax error: operand expected', p > 0 ? src.slice(toks[p - 1].at) : '');
        }
        if (t.t === 'op') {
            if (t.v === '++' || t.v === '--') {
                p++;
                const n = toks[p];
                if (!n || n.t !== 'name') {
                    throw new ArithError('syntax error: operand expected', rest());
                }
                p++;
                const v = wrap(varValue(n.v, live) + (t.v === '++' ? 1n : -1n));
                if (live) {
                    vars.set(n.v, String(v));
                }
                return v;
            }
            if (['+', '-', '!', '~'].includes(t.v)) {
                p++;
                const v = unary(live);
                if (t.v === '-') {
                    return wrap(-v);
                }
                if (t.v === '!') {
                    return v === 0n ? 1n : 0n;
                }
                return t.v === '~' ? wrap(~v) : v;
            }
            if (t.v === '(') {
                p++;
                const v = comma(live);
                if (!peekOp(')')) {
                    throw new ArithError("missing `)'", rest());
                }
                p++;
                return v;
            }
            throw new ArithError('syntax error: operand expected', rest());
        }
        if (t.t === 'num') {
            p++;
            return numberValue(t.v, src.slice(t.at));
        }
        p++;
        if (peekOp('++') || peekOp('--')) {
            const op = toks[p].v;
            p++;
            const old = varValue(t.v, live);
            if (live) {
                vars.set(t.v, String(wrap(old + (op === '++' ? 1n : -1n))));
            }
            return old;
        }
        return varValue(t.v, live);
    };
    if (!toks.length) {
        return 0n;
    }
    const value = comma(true);
    if (p < toks.length) {
        throw new ArithError('syntax error in expression', rest());
    }
    return value;
};
