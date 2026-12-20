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
 * The bc calculator (GNU bc 1.07 language): arbitrary precision numbers with scale, ibase and obase, variables,
 * arrays, functions, if/while/for, print and strings, and the math library of -l.
 *
 * Numbers follow lib/number.c of GNU bc: every operation truncates to the same scale, so results match digit for digit.
 * Runtime messages give the same "adr" as GNU bc: the parser lays out every statement with the byte sizes of GNU's code
 * generator (bc.y, load.c). Syntax errors skip the rest of the line; GNU's yacc recovery can report a second error on
 * some broken lines.
 *
 * @module     filter_shelllab/engine/bc-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-bitwise */

import {FsError} from './vfs-lazy';

/**
 * The math library of bc -l: libmath.b of GNU bc 1.07.1 (Copyright (C) 1991-1994, 1997, 2006, 2008, 2012-2017 Free
 * Software Foundation, Inc., GPL v3 or later), without its comments.
 */
const LIBMATH = `scale = 20
define e(x) {
  auto  a, b, d, e, f, i, m, n, v, z
  if (ibase != A) {
     b = ibase;
     ibase = A;
     v = e(x);
     ibase = b;
     return (v);
  }
  if (x<0) {
    m = 1
    x = -x
  }
  z = scale;
  n = 6 + z + .44*x;
  scale = scale(x)+1;
  while (x > 1) {
    f += 1;
    x /= 2;
    scale += 1;
  }
  scale = n;
  v = 1+x
  a = x
  d = 1
  for (i=2; 1; i++) {
    e = (a *= x) / (d *= i)
    if (e == 0) {
      if (f>0) while (f--)  v = v*v;
      scale = z
      if (m) return (1/v);
      return (v/1);
    }
    v += e
  }
}
define l(x) {
  auto b, e, f, i, m, n, v, z
  if (ibase != A) {
     b = ibase;
     ibase = A;
     v = l(x);
     ibase = b;
     return (v);
  }
  if (x <= 0) return ((1 - 10^scale)/1)
  z = scale;
  scale = 6 + scale;
  f = 2;
  i=0
  while (x >= 2) {
    f *= 2;
    x = sqrt(x);
  }
  while (x <= .5) {
    f *= 2;
    x = sqrt(x);
  }
  v = n = (x-1)/(x+1)
  m = n*n
  for (i=3; 1; i+=2) {
    e = (n *= m) / i
    if (e == 0) {
      v = f*v
      scale = z
      return (v/1)
    }
    v += e
  }
}
define s(x) {
  auto  b, e, i, m, n, s, v, z
  if (ibase != A) {
     b = ibase;
     ibase = A;
     v = s(x);
     ibase = b;
     return (v);
  }
  z = scale
  scale = 1.1*z + 2;
  v = a(1)
  if (x < 0) {
    m = 1;
    x = -x;
  }
  scale = 0
  n = (x / v + 2 )/4
  x = x - 4*n*v
  if (n%2) x = -x
  scale = z + 2;
  v = e = x
  s = -x*x
  for (i=3; 1; i+=2) {
    e *= s/(i*(i-1))
    if (e == 0) {
      scale = z
      if (m) return (-v/1);
      return (v/1);
    }
    v += e
  }
}
define c(x) {
  auto b, v, z;
  if (ibase != A) {
     b = ibase;
     ibase = A;
     v = c(x);
     ibase = b;
     return (v);
  }
  z = scale;
  scale = scale*1.2;
  v = s(x+a(1)*2);
  scale = z;
  return (v/1);
}
define a(x) {
  auto a, b, e, f, i, m, n, s, v, z
  if (ibase != A) {
     b = ibase;
     ibase = A;
     v = a(x);
     ibase = b;
     return (v);
  }
  m = 1;
  if (x<0) {
    m = -1;
    x = -x;
  }
  if (x==1) {
    if (scale <= 25) return (.7853981633974483096156608/m)
    if (scale <= 40) return (.7853981633974483096156608458198757210492/m)
    if (scale <= 60) \\
      return (.785398163397448309615660845819875721049292349843776455243736/m)
  }
  if (x==.2) {
    if (scale <= 25) return (.1973955598498807583700497/m)
    if (scale <= 40) return (.1973955598498807583700497651947902934475/m)
    if (scale <= 60) \\
      return (.197395559849880758370049765194790293447585103787852101517688/m)
  }
  z = scale;
  if (x > .2)  {
    scale = z+5;
    a = a(.2);
  }
  scale = z+3;
  while (x > .2) {
    f += 1;
    x = (x-.2) / (1+x*.2);
  }
  v = n = x;
  s = -x*x;
  for (i=3; 1; i+=2) {
    e = (n *= s) / i;
    if (e == 0) {
      scale = z;
      return ((f*a+v)/m);
    }
    v += e
  }
}
define j(n,x) {
  auto a, b, d, e, f, i, m, s, v, z
  if (ibase != A) {
     b = ibase;
     ibase = A;
     v = j(n,x);
     ibase = b;
     return (v);
  }
  z = scale;
  scale = 0;
  n = n/1;
  if (n<0) {
    n = -n;
    if (n%2 == 1) m = 1;
  }
  f = 1;
  for (i=2; i<=n; i++) f = f*i;
  scale = 1.5*z;
  f = x^n / 2^n / f;
  v = e = 1;
  s = -x*x/4
  scale = 1.5*z + length(f) - scale(f);
  for (i=1; 1; i++) {
    e =  e * s / i / (n+i);
    if (e == 0) {
       scale = z
       if (m) return (-f*v/1);
       return (f*v/1);
    }
    v += e;
  }
}
`;

const MAX_BASE = 2147483647;
const MAX_SCALE = 2147483647;
const MAX_DIM = 16777215;
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const KEYWORDS = new Set(['define', 'auto', 'return', 'if', 'else', 'while', 'for', 'break', 'continue', 'print', 'quit',
    'halt', 'length', 'scale', 'sqrt', 'ibase', 'obase', 'last', 'read', 'limits', 'warranty']);

// Numbers: {n: BigInt, s: scale}, the value n / 10^s.

const pow10 = (k) => 10n ** BigInt(k);
const num = (n, s = 0) => ({n, s});
const ZERO = num(0n);
const ONE = num(1n);

/**
 * The number with another scale (extra digits are cut off, as GNU bc does).
 *
 * @param {Object} x
 * @param {number} s
 * @returns {Object}
 */
const rescale = (x, s) => (s >= x.s ? num(x.n * pow10(s - x.s), s) : num(x.n / pow10(x.s - s), s));

const add = (a, b, min = 0) => {
    const s = Math.max(a.s, b.s, min);
    return num(rescale(a, s).n + rescale(b, s).n, s);
};
const sub = (a, b, min = 0) => add(a, num(-b.n, b.s), min);
const mul = (a, b, scale) => {
    const full = a.s + b.s;
    return rescale(num(a.n * b.n, full), Math.min(full, Math.max(scale, a.s, b.s)));
};
const div = (a, b, scale) => num((a.n * pow10(scale + b.s)) / (b.n * pow10(a.s)), scale);
const cmp = (a, b) => {
    const s = Math.max(a.s, b.s);
    const d = rescale(a, s).n - rescale(b, s).n;
    if (d === 0n) {
        return 0;
    }
    return d < 0n ? -1 : 1;
};
const isZero = (x) => x.n === 0n;
const abs = (x) => num(x.n < 0n ? -x.n : x.n, x.s);
/**
 * Number of digits of the integer part (at least 1).
 *
 * @param {Object} x
 * @returns {number}
 */
const intLen = (x) => (abs(x).n / pow10(x.s)).toString().length;
/**
 * Integer part as a JS number, 0 when it does not fit (bc_num2long).
 *
 * @param {Object} x
 * @returns {number}
 */
const toLong = (x) => {
    const i = x.n / pow10(x.s);
    return i > 9223372036854775807n || i < -9223372036854775807n ? 0 : Number(i);
};

/** A runtime error (stops the current statement list). */
class BcError extends Error {
    /**
     * @param {string} message
     * @param {Object} [node] the node whose byte code fails (for "adr")
     */
    constructor(message, node) {
        super(message);
        this.adr = node && node.adr !== undefined ? node.adr : 0;
        this.func = null;
    }
}

/** The quit (read at parse time) and halt (at run time) statements. */
class BcExit extends Error {
}

/** A syntax error (the rest of the line is skipped). */
class SyntaxErr extends Error {
}

/**
 * Tokens of a program.
 *
 * @param {string} src
 * @returns {Array<{t: string, v: string, line: number}>} t: num, name, str, op, nl, eof
 */
const lex = (src) => {
    const out = [];
    let line = 1;
    let i = 0;
    const push = (t, v) => out.push({t, v, line});
    while (i < src.length) {
        const c = src[i];
        if (c === ' ' || c === '\t' || c === '\r') {
            i++;
        } else if (c === '\\' && src[i + 1] === '\n') {
            i += 2;
            line++;
        } else if (c === '\n') {
            push('nl', '\n');
            line++;
            i++;
        } else if (c === '#') {
            while (i < src.length && src[i] !== '\n') {
                i++;
            }
        } else if (c === '/' && src[i + 1] === '*') {
            const end = src.indexOf('*/', i + 2);
            const stop = end < 0 ? src.length : end + 2;
            line += (src.slice(i, stop).match(/\n/g) || []).length;
            i = stop;
        } else if (c === '"') {
            const end = src.indexOf('"', i + 1);
            const stop = end < 0 ? src.length : end;
            push('str', src.slice(i + 1, stop));
            line += (src.slice(i, stop).match(/\n/g) || []).length;
            i = stop + 1;
        } else if (/[0-9A-Z]/.test(c) || (c === '.' && /[0-9A-Z]/.test(src[i + 1] || ''))) {
            const m = /^[0-9A-Z]*(?:\.[0-9A-Z]*)?/.exec(src.slice(i));
            // Like the scanner of GNU bc: no trailing point, no leading zeros (but one zero stays).
            const v = m[0].replace(/\.$/, '').replace(/^0+/, '');
            push('num', v === '' ? '0' : v);
            i += m[0].length;
        } else if (/[a-z]/.test(c)) {
            const m = /^[a-z][a-z0-9_]*/.exec(src.slice(i));
            push(KEYWORDS.has(m[0]) ? m[0] : 'name', m[0]);
            i += m[0].length;
        } else {
            const two = src.slice(i, i + 2);
            if (['++', '--', '+=', '-=', '*=', '/=', '%=', '^=', '==', '<=', '>=', '!=', '&&', '||'].includes(two)) {
                push('op', two);
                i += 2;
            } else if ('+-*/%^=<>!()[]{},;.'.includes(c)) {
                push(c === '.' ? 'last' : 'op', c);
                i++;
            } else {
                push('bad', c);
                i++;
            }
        }
    }
    push('eof', '');
    return out;
};

/** Parser of the bc language: items are function definitions or statement lists ended by a new line. */
class Parser {
    /**
     * @param {Array<Object>} tokens
     * @param {Function} onIllegal called with an illegal character token
     */
    constructor(tokens, onIllegal) {
        this.toks = tokens;
        this.i = 0;
        this.loops = 0;
        this.inFunction = false;
        this.hadError = false;
        this.onIllegal = onIllegal;
    }

    /** @returns {Object} the current token (illegal characters are reported and skipped, as GNU's scanner does) */
    get tok() {
        while (this.toks[this.i].t === 'bad') {
            this.onIllegal(this.toks[this.i]);
            this.hadError = true;
            this.i++;
        }
        return this.toks[this.i];
    }

    /**
     * @param {string} v
     * @returns {boolean}
     */
    is(v) {
        const t = this.tok;
        return (t.t === 'op' && t.v === v) || t.t === v;
    }

    /**
     * Take a token or fail.
     *
     * @param {string} v
     * @returns {Object}
     */
    expect(v) {
        if (!this.is(v)) {
            throw new SyntaxErr('syntax error');
        }
        return this.toks[this.i++];
    }

    /**
     * Take a token when it is there.
     *
     * @param {string} v
     * @returns {boolean}
     */
    accept(v) {
        if (this.is(v)) {
            this.i++;
            return true;
        }
        return false;
    }

    /** Skip new lines. */
    newlines() {
        while (this.is('nl')) {
            this.i++;
        }
    }

    /**
     * The next item, or null at the end.
     *
     * @returns {Object|null} {type: 'define', ...} or {type: 'run', body}
     */
    item() {
        if (this.is('eof')) {
            return null;
        }
        if (this.is('define')) {
            return this.define();
        }
        const body = this.stmtList(['nl', 'eof']);
        if (!this.accept('nl') && !this.is('eof')) {
            throw new SyntaxErr('syntax error');
        }
        return {type: 'run', body};
    }

    /**
     * Statements separated by ";" up to one of the end tokens (not taken).
     *
     * @param {string[]} ends
     * @param {boolean} [nlSeparates] new lines separate statements too (inside braces)
     * @returns {Array<Object>}
     */
    stmtList(ends, nlSeparates = false) {
        const list = [];
        for (;;) {
            if (ends.some((e) => this.is(e))) {
                return list;
            }
            if (this.accept(';') || (nlSeparates && this.accept('nl'))) {
                continue;
            }
            list.push(this.stmt());
            if (ends.some((e) => this.is(e))) {
                return list;
            }
            if (!this.accept(';') && !(nlSeparates && this.accept('nl'))) {
                throw new SyntaxErr('syntax error');
            }
        }
    }

    /**
     * One statement.
     *
     * @returns {Object}
     */
    stmt() {
        const t = this.tok;
        if (t.t === 'str') {
            this.i++;
            return {k: 'str', v: t.v};
        }
        switch (t.t) {
            case 'quit':
                throw new BcExit('quit');
            case 'halt':
                this.i++;
                return {k: 'halt'};
            case 'print': {
                this.i++;
                const items = [];
                do {
                    items.push(this.is('str') ? {k: 'pstr', v: this.toks[this.i++].v} : this.expr());
                } while (this.accept(','));
                return {k: 'print', items};
            }
            case 'break':
            case 'continue':
                if (!this.loops) {
                    throw new SyntaxErr(t.t === 'break' ? 'Break outside a for/while' : 'Continue outside a for');
                }
                this.i++;
                return {k: t.t};
            case 'return': {
                this.i++;
                const e = this.is(';') || this.is('nl') || this.is('}') || this.is('eof') || this.is('else') ? null
                    : this.expr();
                if (!this.inFunction) {
                    throw new SyntaxErr('Return outside of a function.');
                }
                return {k: 'return', e};
            }
            case 'if': {
                this.i++;
                this.expect('(');
                const c = this.expr();
                this.expect(')');
                this.newlines();
                const then = this.stmt();
                let other = null;
                if (this.accept('else')) {
                    this.newlines();
                    other = this.stmt();
                }
                return {k: 'if', c, then, other};
            }
            case 'while': {
                this.i++;
                this.expect('(');
                const c = this.expr();
                this.expect(')');
                this.newlines();
                this.loops++;
                const body = this.stmt();
                this.loops--;
                return {k: 'while', c, body};
            }
            case 'for': {
                this.i++;
                this.expect('(');
                const init = this.is(';') ? null : this.expr();
                this.expect(';');
                this.newlines();
                const c = this.is(';') ? null : this.expr();
                this.expect(';');
                this.newlines();
                const step = this.is(')') ? null : this.expr();
                this.expect(')');
                this.newlines();
                this.loops++;
                const body = this.stmt();
                this.loops--;
                return {k: 'for', init, c, step, body};
            }
            default:
                break;
        }
        if (this.accept('{')) {
            const body = this.stmtList(['}', 'eof'], true);
            this.expect('}');
            return {k: 'block', body};
        }
        return {k: 'expr', e: this.expr()};
    }

    /**
     * A function definition.
     *
     * @returns {Object}
     */
    define() {
        this.i++;
        const name = this.expect('name').v;
        this.expect('(');
        const params = [];
        if (!this.is(')')) {
            do {
                const p = this.expect('name').v;
                const arr = this.accept('[');
                if (arr) {
                    this.expect(']');
                }
                params.push({name: p, arr});
            } while (this.accept(','));
        }
        this.expect(')');
        this.newlines();
        this.expect('{');
        this.newlines();
        const autos = [];
        if (this.accept('auto')) {
            do {
                const a = this.expect('name').v;
                const arr = this.accept('[');
                if (arr) {
                    this.expect(']');
                }
                autos.push({name: a, arr});
            } while (this.accept(','));
            if (!this.accept(';')) {
                this.expect('nl');
            }
        }
        this.inFunction = true;
        try {
            const body = this.stmtList(['}', 'eof'], true);
            this.expect('}');
            this.accept('nl');
            return {type: 'define', name, params, autos, body};
        } finally {
            this.inFunction = false;
        }
    }

    /** @returns {Object} */
    expr() {
        return this.or();
    }

    /** @returns {Object} */
    or() {
        let l = this.and();
        while (this.accept('||')) {
            l = {k: 'or', l, r: this.and()};
        }
        return l;
    }

    /** @returns {Object} */
    and() {
        let l = this.not();
        while (this.accept('&&')) {
            l = {k: 'and', l, r: this.not()};
        }
        return l;
    }

    /** @returns {Object} */
    not() {
        if (this.accept('!')) {
            return {k: 'not', e: this.not()};
        }
        return this.rel();
    }

    /** @returns {Object} */
    rel() {
        let l = this.assign();
        for (;;) {
            const op = ['==', '!=', '<', '<=', '>', '>='].find((o) => this.is(o));
            if (!op) {
                return l;
            }
            this.i++;
            l = {k: 'rel', op, l, r: this.assign()};
        }
    }

    /** @returns {Object} */
    assign() {
        const l = this.additive();
        const op = ['=', '+=', '-=', '*=', '/=', '%=', '^='].find((o) => this.is(o));
        if (!op) {
            return l;
        }
        if (!['var', 'elem', 'special'].includes(l.k)) {
            throw new SyntaxErr('syntax error');
        }
        this.i++;
        const r = this.is('!') ? this.not() : this.assign();
        return {k: 'assign', op, target: l, e: r};
    }

    /** @returns {Object} */
    additive() {
        let l = this.term();
        for (;;) {
            const op = ['+', '-'].find((o) => this.is(o));
            if (!op) {
                return l;
            }
            this.i++;
            l = {k: 'bin', op, l, r: this.term()};
        }
    }

    /** @returns {Object} */
    term() {
        let l = this.power();
        for (;;) {
            const op = ['*', '/', '%'].find((o) => this.is(o));
            if (!op) {
                return l;
            }
            this.i++;
            l = {k: 'bin', op, l, r: this.power()};
        }
    }

    /** @returns {Object} */
    power() {
        const l = this.unary();
        if (this.accept('^')) {
            return {k: 'bin', op: '^', l, r: this.power()};
        }
        return l;
    }

    /** @returns {Object} */
    unary() {
        if (this.accept('-')) {
            return {k: 'neg', e: this.unary()};
        }
        if (this.is('++') || this.is('--')) {
            const op = this.toks[this.i++].v;
            const target = this.primary();
            if (!['var', 'elem', 'special'].includes(target.k)) {
                throw new SyntaxErr('syntax error');
            }
            return {k: 'incdec', op, pre: true, target};
        }
        const p = this.primary();
        if (['var', 'elem', 'special'].includes(p.k) && (this.is('++') || this.is('--'))) {
            return {k: 'incdec', op: this.toks[this.i++].v, pre: false, target: p};
        }
        return p;
    }

    /**
     * Arguments of a call up to the closing parenthesis (an array is passed as "name[]").
     *
     * @returns {Array<Object>}
     */
    args() {
        const args = [];
        while (!this.is(')')) {
            if (args.length) {
                this.expect(',');
            }
            if (this.is('name') && this.toks[this.i + 1].v === '[' && this.toks[this.i + 2].v === ']') {
                args.push({k: 'arr', name: this.tok.v});
                this.i += 3;
            } else {
                args.push(this.expr());
            }
        }
        this.expect(')');
        return args;
    }

    /** @returns {Object} */
    primary() {
        const t = this.tok;
        if (t.t === 'num') {
            this.i++;
            return {k: 'num', v: t.v};
        }
        if (t.t === 'last') {
            this.i++;
            return {k: 'special', name: 'last'};
        }
        if (['ibase', 'obase', 'last'].includes(t.t)) {
            this.i++;
            return {k: 'special', name: t.t};
        }
        if (t.t === 'scale') {
            this.i++;
            if (this.accept('(')) {
                const e = this.expr();
                this.expect(')');
                return {k: 'fn', name: 'scale', e};
            }
            return {k: 'special', name: 'scale'};
        }
        if (t.t === 'length' || t.t === 'sqrt') {
            this.i++;
            this.expect('(');
            const e = this.expr();
            this.expect(')');
            return {k: 'fn', name: t.t, e};
        }
        if (this.accept('(')) {
            const e = this.expr();
            this.expect(')');
            return {k: 'paren', e};
        }
        if (t.t === 'name') {
            this.i++;
            if (this.accept('[')) {
                const index = this.expr();
                this.expect(']');
                return {k: 'elem', name: t.v, index};
            }
            if (this.accept('(')) {
                return {k: 'call', name: t.v, args: this.args()};
            }
            return {k: 'var', name: t.v};
        }
        throw new SyntaxErr('syntax error');
    }
}

/**
 * Bytes of a string in GNU bc's byte code.
 *
 * @param {string} s
 * @returns {number}
 */
const bytes = (s) => new TextEncoder().encode(s).length;

/**
 * Lay out an expression like GNU bc's code generator: set node.adr to the address after the instruction that can fail.
 *
 * @param {Object} e
 * @param {number} o address where its code starts
 * @returns {number} address after its code
 */
const layoutExpr = (e, o) => {
    switch (e.k) {
        case 'num':
            return o + (e.v === '0' || e.v === '1' ? 1 : bytes(e.v) + 2);
        case 'var':
        case 'special':
            return o + 2;
        case 'elem':
            e.adr = layoutExpr(e.index, o) + 2;
            return e.adr;
        case 'paren':
            return layoutExpr(e.e, o);
        case 'neg':
        case 'not':
            return layoutExpr(e.e, o) + 1;
        case 'rel':
        case 'bin':
            e.adr = layoutExpr(e.r, layoutExpr(e.l, o)) + 1;
            return e.adr;
        case 'and':
            return layoutExpr(e.r, layoutExpr(e.l, o) + 5) + 6;
        case 'or':
            return layoutExpr(e.r, layoutExpr(e.l, o) + 3) + 8;
        case 'assign': {
            let p = o;
            if (e.target.k === 'elem') {
                p = layoutExpr(e.target.index, p);
                e.target.adr = p + 3;
                p += e.op === '=' ? 0 : 3;
            } else if (e.op !== '=') {
                p += 2;
            }
            p = layoutExpr(e.e, p);
            if (e.op !== '=') {
                p += 1;
                e.opadr = p;
            }
            e.adr = p + 2;
            if (e.target.k === 'elem' && e.op === '=') {
                e.target.adr = e.adr;
            }
            return e.adr;
        }
        case 'incdec': {
            if (e.target.k === 'elem') {
                const p = layoutExpr(e.target.index, o);
                e.adr = p + (e.pre ? 3 : 6);
                e.target.adr = e.adr;
                return p + (e.pre ? 5 : 6);
            }
            e.adr = o + (e.pre ? 2 : 4);
            return o + 4;
        }
        case 'fn':
            e.adr = layoutExpr(e.e, o) + 2;
            return e.adr;
        case 'call': {
            let p = o;
            for (const a of e.args) {
                p = a.k === 'arr' ? p + 3 : layoutExpr(a, p);
            }
            e.adr = p + 2;
            e.cpos = p;
            return p + 3 + e.args.length;
        }
        default:
            return o;
    }
};

/**
 * Lay out a statement (see layoutExpr).
 *
 * @param {Object} s
 * @param {number} o
 * @returns {number}
 */
const layoutStmt = (s, o) => {
    switch (s.k) {
        case 'expr':
            return layoutExpr(s.e, o) + 1;
        case 'str':
            return o + bytes(s.v) + 2;
        case 'print':
            return s.items.reduce((p, it) => (it.k === 'pstr' ? p + bytes(it.v) + 2 : layoutExpr(it, p) + 1), o);
        case 'block':
            return layoutList(s.body, o);
        case 'if': {
            const p = layoutStmt(s.then, layoutExpr(s.c, o) + 3);
            return s.other ? layoutStmt(s.other, p + 3) : p;
        }
        case 'while':
            return layoutStmt(s.body, layoutExpr(s.c, o) + 3) + 3;
        case 'for': {
            let p = s.init ? layoutExpr(s.init, o) + 1 : o;
            p = (s.c ? layoutExpr(s.c, p) : p + 1) + 6;
            p = (s.step ? layoutExpr(s.step, p) + 1 : p) + 3;
            return layoutStmt(s.body, p) + 3;
        }
        case 'break':
        case 'continue':
            return o + 3;
        case 'return':
            return (s.e ? layoutExpr(s.e, o) : o + 1) + 1;
        default:
            return o + 1;
    }
};

/**
 * Lay out statements.
 *
 * @param {Array<Object>} list
 * @param {number} o
 * @returns {number}
 */
const layoutList = (list, o) => list.reduce((p, s) => layoutStmt(s, p), o);

/**
 * Does an expression statement print its value? (GNU bc: not when the top operation is an assignment.)
 *
 * @param {Object} e
 * @returns {boolean}
 */
const isReg = (e) => {
    switch (e.k) {
        case 'assign':
            return false;
        case 'neg':
        case 'not':
            return isReg(e.e);
        case 'bin':
        case 'and':
        case 'or':
            return isReg(e.l) || isReg(e.r);
        default:
            return true;
    }
};

/**
 * Message of an illegal character.
 *
 * @param {string} c
 * @returns {string}
 */
const illegal = (c) => {
    const code = c.codePointAt(0);
    if (code < 32) {
        return `illegal character: ^${String.fromCharCode(code + 64)}`;
    }
    if (code > 126) {
        return `illegal character: \\${(new TextEncoder().encode(c)[0]).toString(8).padStart(3, '0')}`;
    }
    return `illegal character: ${c}`;
};

/** Control flow inside the interpreter. */
class Flow {
    /**
     * @param {string} kind break, continue or return
     * @param {Object} [value]
     */
    constructor(kind, value = ZERO) {
        this.kind = kind;
        this.value = value;
    }
}

/** The interpreter of one bc run. */
class Bc {
    /**
     * @param {Object} ctx
     */
    constructor(ctx) {
        this.ctx = ctx;
        this.scale = 0;
        this.ibase = 10;
        this.obase = 10;
        this.last = ZERO;
        this.vars = new Map();
        this.arrays = new Map();
        this.funcs = new Map();
        this.col = 0;
        this.func = '(main)';
        const len = parseInt(ctx.env.BC_LINE_LENGTH ?? '', 10);
        // BC_LINE_LENGTH: 0 turns the line breaking off, values below 3 give the default 70.
        this.lineSize = Number.isNaN(len) || (len !== 0 && len < 3) ? 70 : len;
        this.buf = '';
    }

    /**
     * Write a character with the line breaking of bc.
     *
     * @param {string} ch
     */
    put(ch) {
        if (ch === '\n') {
            this.col = 0;
            this.buf += '\n';
            return;
        }
        this.col++;
        if (this.lineSize !== 0 && this.col === this.lineSize - 1) {
            this.buf += '\\\n';
            this.col = 1;
        }
        this.buf += ch;
    }

    /**
     * @param {string} text
     */
    putAll(text) {
        for (const ch of text) {
            this.put(ch);
        }
    }

    /** Send the buffered output. */
    flush() {
        if (this.buf) {
            this.ctx.out(this.buf);
            this.buf = '';
        }
    }

    /**
     * A runtime warning or error message.
     *
     * @param {string} kind Runtime error / Runtime warning
     * @param {string} msg
     * @param {Object} [node] the node whose byte code runs (for "adr")
     */
    report(kind, msg, node) {
        this.flush();
        const adr = node && node.adr !== undefined ? node.adr : 0;
        this.ctx.err(`${kind} (func=${this.func}, adr=${adr}): ${msg}\n`);
    }

    /**
     * Run a program text.
     *
     * @param {string} src
     * @param {string} file name for syntax errors
     * @returns {boolean} false after quit or halt
     */
    run(src, file) {
        const p = new Parser(lex(src), (t) => {
            this.flush();
            this.ctx.err(`${file} ${t.line}: ${illegal(t.v)}\n`);
        });
        for (;;) {
            let item;
            try {
                item = p.item();
            } catch (e) {
                if (e instanceof BcExit) {
                    this.flush();
                    return false;
                }
                if (!(e instanceof SyntaxErr)) {
                    throw e;
                }
                const bad = p.tok;
                const line = bad.t === 'nl' ? bad.line + 1 : bad.line;
                this.flush();
                this.ctx.err(`${file} ${line}: ${e.message}\n`);
                while (!p.is('nl') && !p.is('eof')) {
                    p.i++;
                }
                p.accept('nl');
                p.loops = 0;
                p.inFunction = false;
                p.hadError = false;
                continue;
            }
            if (item && p.hadError) {
                p.hadError = false;
                continue;
            }
            if (!item) {
                this.flush();
                return true;
            }
            if (item.type === 'define') {
                layoutList(item.body, 0);
                this.funcs.set(item.name, item);
                continue;
            }
            layoutList(item.body, 0);
            try {
                this.block(item.body);
            } catch (e) {
                if (e instanceof BcExit) {
                    this.flush();
                    return false;
                }
                if (!(e instanceof BcError)) {
                    throw e;
                }
                this.func = e.func || '(main)';
                this.report('Runtime error', e.message, e);
                this.func = '(main)';
            }
            this.flush();
        }
    }

    /**
     * Run statements.
     *
     * @param {Array<Object>} list
     */
    block(list) {
        for (const s of list) {
            this.exec(s);
        }
    }

    /**
     * Run one statement.
     *
     * @param {Object} s
     */
    exec(s) {
        this.ctx.shell.step();
        switch (s.k) {
            case 'expr': {
                const v = this.eval(s.e);
                if (isReg(s.e)) {
                    this.printNum(v);
                    this.put('\n');
                    this.last = v;
                }
                return;
            }
            case 'str':
                this.putAll(s.v);
                return;
            case 'print':
                for (const it of s.items) {
                    if (it.k === 'pstr') {
                        this.putAll(unescape(it.v));
                    } else {
                        const v = this.eval(it);
                        this.printNum(v);
                        this.last = v;
                    }
                }
                return;
            case 'block':
                this.block(s.body);
                return;
            case 'if':
                if (!isZero(this.eval(s.c))) {
                    this.exec(s.then);
                } else if (s.other) {
                    this.exec(s.other);
                }
                return;
            case 'while':
                while (!isZero(this.eval(s.c))) {
                    if (this.loopBody(s.body) === 'break') {
                        break;
                    }
                }
                return;
            case 'for':
                if (s.init) {
                    this.eval(s.init);
                }
                while (!s.c || !isZero(this.eval(s.c))) {
                    if (this.loopBody(s.body) === 'break') {
                        break;
                    }
                    if (s.step) {
                        this.eval(s.step);
                    }
                }
                return;
            case 'break':
            case 'continue':
                throw new Flow(s.k);
            case 'return':
                throw new Flow('return', s.e ? this.eval(s.e) : ZERO);
            case 'halt':
                throw new BcExit('halt');
            default:
                return;
        }
    }

    /**
     * Run a loop body.
     *
     * @param {Object} body
     * @returns {string|null} break when the loop must stop
     */
    loopBody(body) {
        this.ctx.shell.step();
        try {
            this.exec(body);
        } catch (e) {
            if (e instanceof Flow && e.kind !== 'return') {
                return e.kind === 'break' ? 'break' : null;
            }
            throw e;
        }
        return null;
    }

    /**
     * Value of a constant in the current ibase (push_constant of GNU bc).
     *
     * @param {string} text
     * @returns {Object}
     */
    constant(text) {
        const base = this.ibase;
        const d = (c) => DIGITS.indexOf(c);
        if (base === 10 && !/[A-Z]/.test(text)) {
            const [i, f = ''] = text.split('.');
            return num(BigInt((i || '0') + f), f.length);
        }
        const [ip, fp] = text.split('.');
        const B = BigInt(base);
        let build = 0n;
        const chars = [...ip];
        if (chars.length === 1 && fp === undefined) {
            return num(BigInt(d(chars[0])));
        }
        chars.forEach((c, idx) => {
            let v = d(c);
            if (v >= base && !(idx === 0 && chars.length === 1)) {
                v = base - 1;
            }
            build = build * B + BigInt(v);
        });
        let result = num(build);
        if (fp !== undefined) {
            let f = 0n;
            let divisor = 1n;
            for (const c of fp) {
                f = f * B + BigInt(Math.min(d(c), base - 1));
                divisor *= B;
            }
            result = add(result, div(num(f), num(divisor), fp.length));
        }
        return result;
    }

    /**
     * Evaluate an expression.
     *
     * @param {Object} e
     * @returns {Object}
     */
    eval(e) {
        switch (e.k) {
            case 'num':
                return this.constant(e.v);
            case 'paren':
                return this.eval(e.e);
            case 'var':
            case 'elem':
            case 'special':
                return this.load(e);
            case 'neg': {
                const v = this.eval(e.e);
                return num(-v.n, v.s);
            }
            case 'not':
                return isZero(this.eval(e.e)) ? ONE : ZERO;
            case 'and':
                return !isZero(this.eval(e.l)) && !isZero(this.eval(e.r)) ? ONE : ZERO;
            case 'or':
                return !isZero(this.eval(e.l)) || !isZero(this.eval(e.r)) ? ONE : ZERO;
            case 'rel': {
                const c = cmp(this.eval(e.l), this.eval(e.r));
                const ok = {'==': c === 0, '!=': c !== 0, '<': c < 0, '<=': c <= 0, '>': c > 0, '>=': c >= 0}[e.op];
                return ok ? ONE : ZERO;
            }
            case 'bin':
                return this.binary(e.op, this.eval(e.l), this.eval(e.r), e);
            case 'assign': {
                let v = this.eval(e.e);
                if (e.op !== '=') {
                    v = this.binary(e.op[0], this.load(e.target), v, {adr: e.opadr});
                }
                return this.store(e.target, v, e);
            }
            case 'incdec': {
                const old = this.load(e.target);
                const v = e.op === '++' ? add(old, ONE) : sub(old, ONE);
                const stored = this.store(e.target, v, e);
                return e.pre ? stored : old;
            }
            case 'fn': {
                const v = this.eval(e.e);
                if (e.name === 'length') {
                    const len = intLen(v);
                    return num(BigInt(len === 1 && v.s !== 0 && abs(v).n < pow10(v.s) ? v.s : len + v.s));
                }
                if (e.name === 'scale') {
                    return num(BigInt(v.s));
                }
                return this.sqrt(v, e);
            }
            case 'call':
                return this.call(e);
            default:
                throw new BcError('bad expression');
        }
    }

    /**
     * A binary operation.
     *
     * @param {string} op
     * @param {Object} a
     * @param {Object} b
     * @param {Object} node for error messages
     * @returns {Object}
     */
    binary(op, a, b, node) {
        switch (op) {
            case '+':
                return add(a, b);
            case '-':
                return sub(a, b);
            case '*':
                return mul(a, b, this.scale);
            case '/':
                if (isZero(b)) {
                    throw new BcError('Divide by zero', node);
                }
                return div(a, b, this.scale);
            case '%': {
                if (isZero(b)) {
                    throw new BcError('Modulo by zero', node);
                }
                const rs = Math.max(a.s, b.s + this.scale);
                return sub(a, mul(div(a, b, this.scale), b, rs), rs);
            }
            default:
                return this.raise(a, b, node);
        }
    }

    /**
     * Power a ^ b (bc_raise).
     *
     * @param {Object} a
     * @param {Object} b
     * @param {Object} [node] for messages
     * @returns {Object}
     */
    raise(a, b, node) {
        if (b.s !== 0) {
            this.report('Runtime warning', 'non-zero scale in exponent', node);
        }
        const exponent = toLong(b);
        if (exponent === 0) {
            if (intLen(b) > 1 || abs(b).n >= pow10(b.s)) {
                throw new BcError('exponent too large in raise', node);
            }
            return ONE;
        }
        const neg = exponent < 0;
        let u = BigInt(Math.abs(exponent));
        const rscale = neg ? this.scale : Math.min(a.s * Number(u), Math.max(this.scale, a.s));
        let power = a;
        let pwrscale = a.s;
        while ((u & 1n) === 0n) {
            pwrscale <<= 1;
            power = mul(power, power, pwrscale);
            u >>= 1n;
        }
        let temp = power;
        let calcscale = pwrscale;
        u >>= 1n;
        while (u > 0n) {
            this.ctx.shell.step();
            pwrscale <<= 1;
            power = mul(power, power, pwrscale);
            if ((u & 1n) === 1n) {
                calcscale = pwrscale + calcscale;
                temp = mul(temp, power, calcscale);
            }
            u >>= 1n;
        }
        if (neg) {
            if (isZero(temp)) {
                throw new BcError('Divide by zero', node);
            }
            return div(ONE, temp, rscale);
        }
        return temp.s > rscale ? rescale(temp, rscale) : temp;
    }

    /**
     * Square root (bc_sqrt).
     *
     * @param {Object} x
     * @param {Object} node for messages
     * @returns {Object}
     */
    sqrt(x, node) {
        const c = cmp(x, ZERO);
        if (c < 0) {
            throw new BcError('Square root of a negative number', node);
        }
        if (c === 0) {
            return ZERO;
        }
        const c1 = cmp(x, ONE);
        if (c1 === 0) {
            return ONE;
        }
        const rscale = Math.max(this.scale, x.s);
        const point5 = num(5n, 1);
        let guess;
        let cscale;
        if (c1 < 0) {
            guess = ONE;
            cscale = x.s;
        } else {
            let g1 = mul(num(BigInt(intLen(x))), point5, 0);
            g1 = num(g1.n / pow10(g1.s), 0);
            guess = this.raise(num(10n), g1);
            cscale = 3;
        }
        const nearZero = (d, s) => {
            const t = rescale(abs(d), Math.min(s, d.s)).n;
            return t === 0n || t === 1n;
        };
        for (;;) {
            this.ctx.shell.step();
            const guess1 = guess;
            guess = div(x, guess, cscale);
            guess = add(guess, guess1, 0);
            guess = mul(guess, point5, cscale);
            const diff = sub(guess, guess1, cscale + 1);
            if (nearZero(diff, cscale)) {
                if (cscale < rscale + 1) {
                    cscale = Math.min(cscale * 3, rscale + 1);
                } else {
                    break;
                }
            }
        }
        return div(guess, ONE, rscale);
    }

    /**
     * Value of a variable, array element or special variable.
     *
     * @param {Object} e
     * @returns {Object}
     */
    load(e) {
        if (e.k === 'var') {
            return this.vars.get(e.name) || ZERO;
        }
        if (e.k === 'elem') {
            const idx = this.index(e);
            return (this.arrays.get(e.name) || new Map()).get(idx) || ZERO;
        }
        if (e.name === 'scale') {
            return num(BigInt(this.scale));
        }
        if (e.name === 'ibase') {
            return num(BigInt(this.ibase));
        }
        if (e.name === 'obase') {
            return num(BigInt(this.obase));
        }
        return this.last;
    }

    /**
     * Index of an array element.
     *
     * @param {Object} e
     * @returns {number}
     */
    index(e) {
        const v = this.eval(e.index);
        const idx = toLong(v);
        if (idx < 0 || idx > MAX_DIM || (idx === 0 && !isZero(rescale(v, 0)))) {
            throw new BcError(`Array ${e.name} subscript out of bounds.`, e);
        }
        return idx;
    }

    /**
     * Store a value.
     *
     * @param {Object} e
     * @param {Object} v
     * @param {Object} node the assignment (for messages)
     * @returns {Object} the value stored
     */
    store(e, v, node) {
        if (e.k === 'var') {
            this.vars.set(e.name, v);
            return v;
        }
        if (e.k === 'elem') {
            const idx = this.index(e);
            if (!this.arrays.has(e.name)) {
                this.arrays.set(e.name, new Map());
            }
            this.arrays.get(e.name).set(idx, v);
            return v;
        }
        if (e.name === 'last') {
            this.last = v;
            return v;
        }
        let temp;
        if (v.n < 0n) {
            const what = {ibase: 'ibase', obase: 'obase', scale: 'scale'}[e.name];
            this.report('Runtime warning', `negative ${what}, set to ${e.name === 'scale' ? 0 : 2}`, node);
            temp = e.name === 'scale' ? 0 : 2;
        } else {
            temp = toLong(v);
            if (temp === 0 && !isZero(rescale(v, 0))) {
                temp = Infinity;
            }
        }
        if (e.name === 'ibase') {
            if (temp < 2) {
                this.report('Runtime warning', 'ibase too small, set to 2', node);
                temp = 2;
            } else if (temp > 36) {
                this.report('Runtime warning', 'ibase too large, set to 36', node);
                temp = 36;
            }
            this.ibase = temp;
        } else if (e.name === 'obase') {
            if (temp < 2) {
                this.report('Runtime warning', 'obase too small, set to 2', node);
                temp = 2;
            } else if (temp > MAX_BASE) {
                this.report('Runtime warning', `obase too large, set to ${MAX_BASE}`, node);
                temp = MAX_BASE;
            }
            this.obase = temp;
        } else {
            if (temp > MAX_SCALE) {
                this.report('Runtime warning', `scale too large, set to ${MAX_SCALE}`, node);
                temp = MAX_SCALE;
            }
            this.scale = temp;
        }
        return num(BigInt(temp));
    }

    /**
     * Call a function: parameters and autos hide the global names until the return (dynamic scope).
     *
     * @param {Object} e
     * @returns {Object}
     */
    call(e) {
        const f = this.funcs.get(e.name);
        if (!f) {
            throw new BcError(`Function ${e.name} not defined.`, e);
        }
        // GNU checks the arguments one by one while it reads their types.
        const at = (n) => ({adr: (e.cpos ?? 0) + 3 + n});
        for (let i = 0; i < Math.min(f.params.length, e.args.length); i++) {
            if (f.params[i].arr !== (e.args[i].k === 'arr')) {
                throw new BcError('Parameter type mismatch', at(i));
            }
        }
        if (f.params.length !== e.args.length) {
            throw new BcError('Parameter number mismatch', at(Math.min(f.params.length, e.args.length)));
        }
        const values = e.args.map((a) => {
            return a.k === 'arr' ? new Map(this.arrays.get(a.name) || []) : this.eval(a);
        });
        const locals = [...f.params, ...f.autos];
        const saved = locals.map((l) => [l, l.arr ? this.arrays.get(l.name) : this.vars.get(l.name)]);
        f.params.forEach((p, i) => (p.arr ? this.arrays.set(p.name, values[i]) : this.vars.set(p.name, values[i])));
        f.autos.forEach((a) => (a.arr ? this.arrays.set(a.name, new Map()) : this.vars.set(a.name, ZERO)));
        const caller = this.func;
        this.func = f.name;
        this.ctx.shell.step();
        try {
            this.block(f.body);
            return ZERO;
        } catch (err) {
            if (err instanceof Flow && err.kind === 'return') {
                return err.value;
            }
            if (err instanceof BcError && !err.func) {
                err.func = f.name;
            }
            throw err;
        } finally {
            this.func = caller;
            for (const [l, v] of saved.reverse()) {
                const map = l.arr ? this.arrays : this.vars;
                if (v === undefined) {
                    map.delete(l.name);
                } else {
                    map.set(l.name, v);
                }
            }
        }
    }

    /**
     * Print a number in obase (bc_out_num).
     *
     * @param {Object} x
     */
    printNum(x) {
        let s = x.n < 0n ? '-' : '';
        if (isZero(x)) {
            this.putAll(`${s}0`);
            return;
        }
        if (this.obase === 10) {
            const a = abs(x);
            const ip = a.n / pow10(a.s);
            if (ip !== 0n) {
                s += ip.toString();
            }
            if (a.s > 0) {
                s += '.' + (a.n % pow10(a.s)).toString().padStart(a.s, '0');
            }
            this.putAll(s);
            return;
        }
        const base = BigInt(this.obase);
        const width = String(this.obase - 1).length;
        const digit = (d, space) => (this.obase <= 16 ? DIGITS[d] : `${space ? ' ' : ''}${String(d).padStart(width, '0')}`);
        let intPart = abs(rescale(x, 0)).n;
        let frac = abs(sub(x, rescale(x, 0), 0));
        const digits = [];
        while (intPart > 0n) {
            digits.unshift(Number(intPart % base));
            intPart /= base;
        }
        s += digits.map((d) => digit(d, true)).join('');
        if (x.s > 0) {
            s += '.';
            let t = ONE;
            let first = true;
            while (intLen(t) <= x.s) {
                this.ctx.shell.step();
                frac = mul(frac, num(base), x.s);
                const fd = toLong(frac);
                frac = sub(frac, num(BigInt(fd)), 0);
                s += digit(fd, !first);
                first = false;
                t = mul(t, num(base), 0);
            }
        }
        this.putAll(s);
    }
}

/**
 * Escapes of a string in a print statement.
 *
 * @param {string} s
 * @returns {string}
 */
const unescape = (s) => {
    let out = '';
    for (let i = 0; i < s.length; i++) {
        if (s[i] !== '\\') {
            out += s[i];
            continue;
        }
        const c = s[++i];
        const map = {a: '\x07', b: '\b', f: '\f', n: '\n', q: '"', r: '\r', t: '\t', '\\': '\\'};
        if (c !== undefined && map[c] !== undefined) {
            out += map[c];
        }
    }
    return out;
};

/**
 * The bc command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
export const bc = (ctx) => {
    const files = [];
    let mathlib = false;
    for (const a of ctx.args) {
        if (a === '-l' || a === '--mathlib') {
            mathlib = true;
        } else if (/^-[lqsw]+$/.test(a)) {
            mathlib = mathlib || a.includes('l');
        } else if (['-q', '--quiet', '-s', '--standard', '-w', '--warn'].includes(a)) {
            continue;
        } else if (a === '-v' || a === '--version') {
            ctx.out('bc 1.07.1\nCopyright 1991-1994, 1997, 1998, 2000, 2004, 2006, 2008, 2012-2017 Free Software ' +
                'Foundation, Inc.\n');
            return 0;
        } else if (a.startsWith('-') && a !== '-') {
            ctx.err(`bc: invalid option -- '${a.replace(/^-+/, '')[0]}'\nusage: bc [options] [file ...]\n`);
            return 1;
        } else {
            files.push(a);
        }
    }
    const b = new Bc(ctx);
    if (mathlib) {
        b.run(LIBMATH, 'libmath');
    }
    for (const name of files) {
        let text;
        try {
            text = ctx.vfs.readFile(name, ctx.shell.cwd);
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            ctx.err(`File ${name} is unavailable.\n`);
            return 1;
        }
        if (!b.run(text, name)) {
            return 0;
        }
    }
    b.run(ctx.stdin, '(standard_in)');
    return 0;
};
