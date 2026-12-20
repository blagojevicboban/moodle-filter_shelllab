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
 * C printf formatting, the printf builtin of bash and the printf of awk.
 *
 * @module     filter_shelllab/engine/printf-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-bitwise, no-control-regex, no-nested-ternary */

/**
 * Turn backslash escapes into characters (printf format, %b, echo -e).
 *
 * @param {string} text
 * @param {boolean} [percentB=false] %b rules: \0NNN octal and \c stops the output
 * @returns {{text: string, stop: boolean}}
 */
export const unescapeC = (text, percentB = false) => {
    let out = '';
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c !== '\\' || i + 1 >= text.length) {
            out += c;
            continue;
        }
        const n = text[++i];
        const simple = {n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', e: '\x1b', E: '\x1b', '\\': '\\',
            '"': '"', "'": "'"}[n];
        if (simple !== undefined) {
            out += simple;
            continue;
        }
        if (n === 'c' && percentB) {
            return {text: out, stop: true};
        }
        if (/[0-7]/.test(n)) {
            const max = percentB && n === '0' ? 4 : 3;
            const m = new RegExp(`^[0-7]{1,${max}}`).exec(text.slice(i));
            out += String.fromCharCode(parseInt(m[0], 8) & 0xff);
            i += m[0].length - 1;
            continue;
        }
        if (n === 'x') {
            const m = /^[0-9a-fA-F]{1,2}/.exec(text.slice(i + 1));
            if (m) {
                out += String.fromCharCode(parseInt(m[0], 16));
                i += m[0].length;
                continue;
            }
        }
        if (n === 'u' || n === 'U') {
            const m = new RegExp(`^[0-9a-fA-F]{1,${n === 'u' ? 4 : 8}}`).exec(text.slice(i + 1));
            if (m) {
                out += String.fromCodePoint(parseInt(m[0], 16));
                i += m[0].length;
                continue;
            }
        }
        out += `\\${n}`;
    }
    return {text: out, stop: false};
};

/**
 * Quote a word for the shell like printf %q of bash.
 *
 * @param {string} s
 * @returns {string}
 */
export const shellQuote = (s) => {
    if (s === '') {
        return "''";
    }
    if (/[\n\t\r\x00-\x1f]/.test(s)) {
        return "$'" + s.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r') + "'";
    }
    return s.replace(/[^A-Za-z0-9_./:,=+@%^\-\u0080-￿]/g, '\\$&');
};

/**
 * Format a number in C %e style.
 *
 * @param {number} v
 * @param {number} prec
 * @param {boolean} upper
 * @returns {string}
 */
const expFormat = (v, prec, upper) => {
    let s = v.toExponential(prec);
    s = s.replace(/e([+-])(\d)$/, 'e$10$2');
    return upper ? s.toUpperCase() : s;
};

/**
 * Format a number in C %g style.
 *
 * @param {number} v
 * @param {number} prec
 * @param {boolean} alt # flag: keep trailing zeros
 * @param {boolean} upper
 * @returns {string}
 */
export const gFormat = (v, prec, alt, upper) => {
    const p = prec === 0 ? 1 : prec;
    if (v === 0) {
        return alt ? (0).toFixed(p - 1) : '0';
    }
    if (!isFinite(v)) {
        return v > 0 ? (upper ? 'INF' : 'inf') : (upper ? '-INF' : '-inf');
    }
    const exp = Math.floor(Math.log10(Math.abs(Number(v.toExponential(p - 1)))));
    let s;
    if (exp < -4 || exp >= p) {
        s = expFormat(v, p - 1, upper);
        if (!alt) {
            s = s.replace(/\.?0+(e)/i, '$1');
        }
    } else {
        s = v.toFixed(Math.max(0, p - 1 - exp));
        if (!alt && s.includes('.')) {
            s = s.replace(/\.?0+$/, '');
        }
    }
    return s;
};

/**
 * Apply flags and width to a formatted value.
 *
 * @param {string} body digits or text
 * @param {Object} spec flags, width
 * @param {boolean} numeric zero padding and sign flags apply
 * @returns {string}
 */
const fit = (body, spec, numeric) => {
    let s = body;
    if (numeric && !s.startsWith('-')) {
        if (spec.flags.includes('+')) {
            s = '+' + s;
        } else if (spec.flags.includes(' ')) {
            s = ' ' + s;
        }
    }
    const w = spec.width;
    if ([...s].length >= w) {
        return s;
    }
    if (spec.flags.includes('-')) {
        return s + ' '.repeat(w - [...s].length);
    }
    if (numeric && spec.flags.includes('0') && spec.zeroOk) {
        const sign = /^[+\- ]/.test(s) ? s[0] : '';
        const rest = sign ? s.slice(1) : s;
        const prefix = /^0[xX]/.test(rest) ? rest.slice(0, 2) : '';
        return sign + prefix + rest.slice(prefix.length).padStart(w - sign.length - prefix.length, '0');
    }
    return ' '.repeat(w - [...s].length) + s;
};

/**
 * Format one directive.
 *
 * @param {Object} spec flags, width, prec (null when not given), conv
 * @param {*} value number for numeric conversions, string otherwise
 * @returns {string}
 */
export const formatOne = (spec, value) => {
    const prec = spec.prec;
    const conv = spec.conv;
    spec.zeroOk = true;
    switch (conv) {
        case 'd': case 'i': case 'u': {
            let n = Math.trunc(value);
            if (!isFinite(n)) {
                n = 0;
            }
            let digits = String(Math.abs(n));
            if (prec !== null) {
                digits = prec === 0 && n === 0 ? '' : digits.padStart(prec, '0');
                spec.zeroOk = false;
            }
            return fit((n < 0 ? '-' : '') + digits, spec, true);
        }
        case 'o': case 'x': case 'X': {
            let n = Math.trunc(value);
            if (n < 0) {
                n = Number(BigInt.asUintN(64, BigInt(n)));
            }
            let digits = n.toString(conv === 'o' ? 8 : 16);
            if (conv === 'X') {
                digits = digits.toUpperCase();
            }
            if (prec !== null) {
                digits = digits.padStart(prec, '0');
                spec.zeroOk = false;
            }
            if (spec.flags.includes('#') && n !== 0) {
                digits = (conv === 'o' ? '0' : (conv === 'x' ? '0x' : '0X')) + digits;
            }
            return fit(digits, spec, true);
        }
        case 'f': case 'F':
            return fit(isFinite(value) ? value.toFixed(prec ?? 6) : (value > 0 ? 'inf' : (value < 0 ? '-inf' : 'nan')), spec, true);
        case 'e': case 'E':
            return fit(expFormat(value, prec ?? 6, conv === 'E'), spec, true);
        case 'g': case 'G':
            return fit(gFormat(value, prec ?? 6, spec.flags.includes('#'), conv === 'G'), spec, true);
        case 'c':
            return fit([...String(value)][0] ?? '', spec, false);
        default: {
            let s = String(value);
            if (prec !== null) {
                s = [...s].slice(0, prec).join('');
            }
            return fit(s, spec, false);
        }
    }
};

/**
 * Value of a numeric argument of the printf builtin.
 *
 * @param {string} arg
 * @param {boolean} float
 * @returns {{value: number, ok: boolean}}
 */
const numberArg = (arg, float) => {
    if (arg === undefined || arg === '') {
        return {value: 0, ok: true};
    }
    if (/^['"]/.test(arg)) {
        return {value: arg.length > 1 ? arg.codePointAt(1) : 0, ok: true};
    }
    const t = arg.trim();
    const re = float ? /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?|^[+-]?0[xX][0-9a-fA-F]+/
        : /^[+-]?(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9]\d*)/;
    const m = re.exec(t);
    if (!m) {
        return {value: 0, ok: false};
    }
    let v;
    const sign = m[0].startsWith('-') ? -1 : 1;
    const body = m[0].replace(/^[+-]/, '');
    if (/^0[xX]/.test(body)) {
        v = parseInt(body, 16);
    } else if (!float && /^0[0-7]+$/.test(body)) {
        v = parseInt(body, 8);
    } else {
        v = Number(body);
    }
    return {value: sign * v, ok: m[0].length === t.length};
};

/**
 * Run the printf builtin's format over its arguments.
 *
 * @param {string} format
 * @param {string[]} args
 * @param {Function} warn called with the message of an invalid argument (without prefix)
 * @returns {{out: string, ok: boolean}}
 */
export const shellPrintf = (format, args, warn) => {
    let out = '';
    let ok = true;
    let k = 0;
    const next = () => args[k++];
    const re = /%([-+ #0]*)(\*|\d+)?(?:\.(\*|\d*))?([diouxXeEfFgGcsbq%])|%(.?)/g;
    do {
        const start = k;
        let stop = false;
        let last = 0;
        let m;
        re.lastIndex = 0;
        while ((m = re.exec(format)) !== null) {
            out += unescapeC(format.slice(last, m.index)).text;
            last = re.lastIndex;
            if (m[4] === undefined) {
                warn(`%${m[5]}: invalid format character`);
                ok = false;
                stop = true;
                break;
            }
            if (m[4] === '%') {
                out += '%';
                continue;
            }
            const spec = {flags: m[1], width: 0, prec: null, conv: m[4]};
            if (m[2] === '*') {
                const w = numberArg(next(), false).value;
                spec.width = Math.abs(w);
                if (w < 0) {
                    spec.flags += '-';
                }
            } else if (m[2]) {
                spec.width = Number(m[2]);
            }
            if (m[3] !== undefined) {
                spec.prec = m[3] === '*' ? numberArg(next(), false).value : Number(m[3] || 0);
            }
            const arg = next();
            if ('diouxX'.includes(spec.conv) || 'eEfFgG'.includes(spec.conv)) {
                const float = 'eEfFgG'.includes(spec.conv);
                const n = numberArg(arg, float);
                if (!n.ok) {
                    warn(`${arg}: invalid number`);
                    ok = false;
                }
                out += formatOne(spec, n.value);
            } else if (spec.conv === 'b') {
                const r = unescapeC(arg ?? '', true);
                out += formatOne(Object.assign(spec, {conv: 's'}), r.text);
                if (r.stop) {
                    return {out, ok};
                }
            } else if (spec.conv === 'q') {
                out += formatOne(Object.assign(spec, {conv: 's'}), shellQuote(arg ?? ''));
            } else {
                out += formatOne(spec, arg ?? '');
            }
        }
        if (stop) {
            break;
        }
        out += unescapeC(format.slice(last)).text;
        if (k === start) {
            break;
        }
    } while (k < args.length);
    return {out, ok};
};

/**
 * The printf builtin.
 *
 * @param {Object} sh
 * @returns {Function}
 */
export const printfBuiltin = (sh) => (ctx) => {
    let args = ctx.args;
    let target = null;
    if (args[0] === '-v') {
        target = args[1];
        args = args.slice(2);
        if (target === undefined) {
            ctx.err(`${sh.prefix()}printf: -v: option requires an argument\n` +
                'printf: usage: printf [-v var] format [arguments]\n');
            return 2;
        }
    }
    if (args[0] === '--') {
        args = args.slice(1);
    }
    if (!args.length) {
        ctx.err(`${sh.prefix()}printf: usage: printf [-v var] format [arguments]\n`);
        return 2;
    }
    const r = shellPrintf(args[0], args.slice(1), (msg) => ctx.err(`${sh.prefix()}printf: ${msg}\n`));
    if (target !== null) {
        sh.setVar(target, r.out);
    } else {
        ctx.out(r.out);
    }
    return r.ok ? 0 : 1;
};
