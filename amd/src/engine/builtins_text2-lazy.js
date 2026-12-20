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
 * Text commands of phase 1: head, tail, sort, uniq, cut, tr, tee, seq, nl, rev, diff.
 *
 * @module     filter_shelllab/engine/builtins_text2-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, max-depth, no-nested-ternary */

import {FsError, ERRORS, compareBytes} from './vfs-lazy';
import {getopt, badOption, qa, qc} from './common-lazy';
import {matchLines, splitLines} from './textdiff-lazy';
import {strftime} from './builtins_sys-lazy';

/**
 * Read files (or stdin for none and "-"); on an error print the message made by fail and give null.
 *
 * @param {Object} ctx
 * @param {string[]} names
 * @param {Function} fail (name, error text) => message
 * @returns {Array<{name: string, text: string|null, stdin: boolean}>}
 */
export const readAll = (ctx, names, fail) => (names.length ? names : ['-']).map((name) => {
    if (name === '-') {
        return {name, text: ctx.stdin, stdin: true};
    }
    try {
        return {name, text: ctx.vfs.readFile(name, ctx.shell.cwd), stdin: false};
    } catch (e) {
        if (!(e instanceof FsError)) {
            throw e;
        }
        ctx.err(fail(name, ERRORS[e.code]));
        return {name, text: null, stdin: false};
    }
});

/**
 * Lines of a text with their line ends.
 *
 * @param {string} text
 * @returns {string[]}
 */
const withEnds = (text) => splitLines(text);

/**
 * Lines of a text without their line ends.
 *
 * @param {string} text
 * @returns {string[]}
 */
export const plainLines = (text) => {
    if (text === '') {
        return [];
    }
    const parts = text.split('\n');
    if (parts[parts.length - 1] === '') {
        parts.pop();
    }
    return parts;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Turn -5 into -n 5 (head and tail).
 *
 * @param {string[]} args
 * @returns {string[]}
 */
const countShorthand = (args) => args.flatMap((a, i) => (/^-\d+$/.test(a) && (i === 0 || args[i - 1] !== '-n')
    ? ['-n', a.slice(1)] : [a]));

/**
 * The head and tail commands.
 *
 * @param {Object} ctx
 * @param {boolean} isTail
 * @returns {number}
 */
const headTail = (ctx, isTail) => {
    const cmd = isTail ? 'tail' : 'head';
    const {opts, values, operands, bad} = getopt(countShorthand(ctx.args), {
        flags: 'qvfF', withValue: 'nc', numbers: true,
        'long': {'--lines': 'n', '--bytes': 'c', '--quiet': 'q', '--silent': 'q', '--verbose': 'v', '--follow': 'f'},
    });
    if (bad) {
        ctx.err(badOption(cmd, bad));
        return 1;
    }
    const spec = values.c ? values.c[values.c.length - 1] : (values.n ? values.n[values.n.length - 1] : '10');
    const m = /^([+-]?)(\d+)$/.exec(spec);
    if (!m) {
        ctx.err(`${cmd}: invalid number of ${values.c ? 'bytes' : 'lines'}: ${qa(spec)}\n`);
        return 1;
    }
    const n = Number(m[2]);
    const sign = m[1];
    const inputs = readAll(ctx, operands, (name, text) => `${cmd}: cannot open ${qa(name)} for reading: ${text}\n`);
    const headers = (inputs.length > 1 && !opts.q) || opts.v;
    let code = 0;
    let first = true;
    for (const input of inputs) {
        if (input.text === null) {
            code = 1;
            continue;
        }
        if (headers) {
            ctx.out(`${first ? '' : '\n'}==> ${input.stdin ? 'standard input' : input.name} <==\n`);
        }
        first = false;
        let out;
        if (values.c) {
            const bytes = encoder.encode(input.text);
            let part;
            if (isTail) {
                part = sign === '+' ? bytes.slice(Math.max(0, n - 1)) : bytes.slice(Math.max(0, bytes.length - n));
            } else {
                part = sign === '-' ? bytes.slice(0, Math.max(0, bytes.length - n)) : bytes.slice(0, n);
            }
            out = decoder.decode(part);
        } else {
            const ls = withEnds(input.text);
            let part;
            if (isTail) {
                part = sign === '+' ? ls.slice(Math.max(0, n - 1)) : ls.slice(Math.max(0, ls.length - n));
            } else {
                part = sign === '-' ? ls.slice(0, Math.max(0, ls.length - n)) : ls.slice(0, n);
            }
            out = part.join('');
        }
        ctx.out(out);
        ctx.shell.step();
    }
    return code;
};

/**
 * Parse a key definition of sort -k.
 *
 * @param {string} text
 * @returns {Object|null}
 */
const sortKey = (text) => {
    const m = /^(\d+)(?:\.(\d+))?([bdfghinMrV]*)(?:,(\d+)(?:\.(\d+))?([bdfghinMrV]*))?$/.exec(text);
    if (!m || Number(m[1]) === 0) {
        return null;
    }
    const flags = (m[3] || '') + (m[6] || '');
    return {
        f1: Number(m[1]), c1: m[2] ? Number(m[2]) : 1, f2: m[4] ? Number(m[4]) : null, c2: m[5] ? Number(m[5]) : 0,
        flags: flags ? Object.fromEntries([...flags].map((c) => [c, true])) : null,
    };
};

/**
 * Leading number of a text for sort -n (0 when there is none).
 *
 * @param {string} s
 * @returns {number}
 */
const leadingNumber = (s) => {
    const m = /^\s*(-?(?:\d+\.?\d*|\.\d+))/.exec(s);
    return m ? Number(m[1]) : 0;
};

/**
 * Value of a human readable number for sort -h.
 *
 * @param {string} s
 * @returns {number}
 */
const humanNumber = (s) => {
    const m = /^\s*(-?(?:\d+\.?\d*|\.\d+))([KMGTPEZY]?)/.exec(s);
    if (!m) {
        return 0;
    }
    const power = ' KMGTPEZY'.indexOf(m[2] || ' ');
    return Number(m[1]) * Math.pow(1024, power);
};

/**
 * Version comparison (sort -V, ls -v): digits compare as numbers.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
const versionCompare = (a, b) => {
    const pa = a.match(/\d+|\D+/g) || [];
    const pb = b.match(/\d+|\D+/g) || [];
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
        const x = pa[i];
        const y = pb[i];
        if (/^\d/.test(x) && /^\d/.test(y)) {
            const d = Number(x) - Number(y);
            if (d !== 0) {
                return d;
            }
        } else if (x !== y) {
            return compareBytes(x, y);
        }
    }
    return pa.length - pb.length;
};

/**
 * The sort command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const sort = (ctx) => {
    const {opts, values, operands, bad} = getopt(ctx.args, {
        flags: 'rnufbchVsMgdi', withValue: 'kto',
        'long': {'--reverse': 'r', '--numeric-sort': 'n', '--unique': 'u', '--ignore-case': 'f', '--key': 'k',
            '--field-separator': 't', '--output': 'o', '--check': 'c', '--human-numeric-sort': 'h', '--version-sort': 'V',
            '--stable': 's', '--ignore-leading-blanks': 'b', '--general-numeric-sort': 'g'},
    });
    if (bad) {
        ctx.err(badOption('sort', bad));
        return 2;
    }
    const sep = values.t ? values.t[values.t.length - 1] : null;
    if (sep !== null && [...sep].length !== 1) {
        ctx.err(`sort: multi-character tab ${qa(sep)}\n`);
        return 2;
    }
    const keys = [];
    for (const k of values.k || []) {
        const key = sortKey(k);
        if (!key) {
            ctx.err(`sort: invalid number at field start: invalid count at start of ${qa(k)}\n`);
            return 2;
        }
        keys.push(key);
    }
    const global = {n: opts.n, r: opts.r, f: opts.f, h: opts.h, V: opts.V, b: opts.b, g: opts.g, d: opts.d, i: opts.i};
    const inputs = readAll(ctx, operands, (name, text) => `sort: cannot read: ${name}: ${text}\n`);
    if (inputs.some((i) => i.text === null)) {
        return 2;
    }
    const all = inputs.flatMap((i) => plainLines(i.text));
    const fields = (line) => {
        if (sep !== null) {
            const parts = line.split(sep);
            let pos = 0;
            return parts.map((p) => {
                const f = {start: pos, end: pos + p.length};
                pos += p.length + sep.length;
                return f;
            });
        }
        const out = [];
        const re = /\s*\S+|\s+$/g;
        let m;
        while ((m = re.exec(line)) !== null) {
            out.push({start: m.index, end: m.index + m[0].length});
            if (m[0] === '') {
                break;
            }
        }
        return out;
    };
    const extract = (line, key, kopts) => {
        const fs = fields(line);
        const f1 = fs[key.f1 - 1];
        if (!f1) {
            return '';
        }
        let start = f1.start;
        if (kopts.b) {
            while (start < f1.end && /\s/.test(line[start])) {
                start++;
            }
        }
        start = Math.min(start + key.c1 - 1, f1.end);
        let end = line.length;
        if (key.f2 !== null) {
            const f2 = fs[key.f2 - 1];
            if (f2) {
                end = key.c2 ? Math.min(f2.start + key.c2, f2.end) : f2.end;
            }
        }
        return line.slice(start, Math.max(start, end));
    };
    const cmpText = (a, b, o) => {
        let x = a;
        let y = b;
        if (o.b) {
            x = x.trimStart();
            y = y.trimStart();
        }
        if (o.d) {
            x = x.replace(/[^A-Za-z0-9\s]/g, '');
            y = y.replace(/[^A-Za-z0-9\s]/g, '');
        }
        if (o.n || o.g) {
            return leadingNumber(x) - leadingNumber(y);
        }
        if (o.h) {
            return humanNumber(x) - humanNumber(y);
        }
        if (o.V) {
            return versionCompare(x, y);
        }
        if (o.f) {
            return compareBytes(x.toUpperCase(), y.toUpperCase());
        }
        return compareBytes(x, y);
    };
    const compareKeys = (a, b) => {
        if (!keys.length) {
            const d = cmpText(a, b, global);
            return global.r ? -d : d;
        }
        for (const key of keys) {
            const kopts = key.flags || global;
            const d = cmpText(extract(a, key, kopts), extract(b, key, kopts), kopts);
            if (d !== 0) {
                return kopts.r ? -d : d;
            }
        }
        return 0;
    };
    const compare = (a, b) => {
        const d = compareKeys(a, b);
        if (d !== 0 || opts.s || opts.u) {
            return d;
        }
        const last = compareBytes(a, b);
        return global.r ? -last : last;
    };
    if (opts.c) {
        for (let i = 1; i < all.length; i++) {
            const d = compare(all[i - 1], all[i]);
            if (d > 0 || (opts.u && d === 0)) {
                ctx.err(`sort: ${operands[0] && operands[0] !== '-' ? operands[0] : '-'}:${i + 1}: disorder: ${all[i]}\n`);
                return 1;
            }
        }
        return 0;
    }
    ctx.shell.step(Math.ceil(all.length / 100));
    const sorted = all.slice().sort(compare);
    const result = opts.u ? sorted.filter((l, i) => i === 0 || compareKeys(sorted[i - 1], l) !== 0) : sorted;
    const text = result.map((l) => l + '\n').join('');
    if (values.o) {
        const name = values.o[values.o.length - 1];
        try {
            ctx.vfs.writeFile(name, ctx.shell.cwd, text);
        } catch (e) {
            if (!(e instanceof FsError) || e.code === 'EDQUOT' && !e.userQuota) {
                throw e;
            }
            ctx.err(`sort: open failed: ${name}: ${ERRORS[e.code]}\n`);
            return 2;
        }
        return 0;
    }
    ctx.out(text);
    return 0;
};

/**
 * The uniq command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const uniq = (ctx) => {
    const {opts, values, operands, bad} = getopt(ctx.args, {
        flags: 'cdui', withValue: 'fsw',
        'long': {'--count': 'c', '--repeated': 'd', '--unique': 'u', '--ignore-case': 'i', '--skip-fields': 'f',
            '--skip-chars': 's', '--check-chars': 'w'},
    });
    if (bad) {
        ctx.err(badOption('uniq', bad));
        return 1;
    }
    if (operands.length > 2) {
        ctx.err(`uniq: extra operand ${qa(operands[2])}\nTry 'uniq --help' for more information.\n`);
        return 1;
    }
    const [input] = readAll(ctx, operands.slice(0, 1), (name, text) => `uniq: ${name}: ${text}\n`);
    if (input.text === null) {
        return 1;
    }
    const skipFields = values.f ? Number(values.f[0]) : 0;
    const skipChars = values.s ? Number(values.s[0]) : 0;
    const width = values.w ? Number(values.w[0]) : Infinity;
    const keyOf = (line) => {
        let k = line;
        for (let i = 0; i < skipFields; i++) {
            k = k.replace(/^\s*\S+/, '');
        }
        k = k.slice(skipChars).slice(0, width);
        return opts.i ? k.toLowerCase() : k;
    };
    const ls = plainLines(input.text);
    let out = '';
    for (let i = 0; i < ls.length;) {
        let j = i + 1;
        while (j < ls.length && keyOf(ls[j]) === keyOf(ls[i])) {
            j++;
        }
        const count = j - i;
        if ((!opts.d || count > 1) && (!opts.u || count === 1)) {
            out += (opts.c ? `${String(count).padStart(7)} ` : '') + ls[i] + '\n';
        }
        i = j;
    }
    if (operands[1] !== undefined) {
        ctx.vfs.writeFile(operands[1], ctx.shell.cwd, out);
        return 0;
    }
    ctx.out(out);
    return 0;
};

/**
 * Parse a list of cut (1,3-5,7-).
 *
 * @param {string} text
 * @returns {Array<[number, number]>|null}
 */
const cutList = (text) => {
    const ranges = [];
    for (const part of text.split(',')) {
        const m = /^(\d*)(-?)(\d*)$/.exec(part);
        if (!m || (m[1] === '' && m[3] === '') || m[1] === '0') {
            return null;
        }
        const a = m[1] === '' ? 1 : Number(m[1]);
        const b = m[2] ? (m[3] === '' ? Infinity : Number(m[3])) : a;
        ranges.push([a, b]);
    }
    return ranges;
};

/**
 * The cut command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const cut = (ctx) => {
    const {opts, values, operands, bad} = getopt(ctx.args, {
        flags: 'sn', withValue: 'dfcbO',
        'long': {'--delimiter': 'd', '--fields': 'f', '--characters': 'c', '--bytes': 'b', '--only-delimited': 's',
            '--complement': 'C', '--output-delimiter': 'O'},
    });
    if (bad) {
        ctx.err(badOption('cut', bad));
        return 1;
    }
    const mode = ['f', 'c', 'b'].filter((k) => values[k]);
    if (mode.length !== 1) {
        ctx.err(mode.length ? 'cut: only one list may be specified\n'
            : "cut: you must specify a list of bytes, characters, or fields\nTry 'cut --help' for more information.\n");
        return 1;
    }
    const which = mode[0];
    const ranges = cutList(values[which][0]);
    if (!ranges) {
        ctx.err(`cut: invalid field value ${qc(values[which][0])}\nTry 'cut --help' for more information.\n`);
        return 1;
    }
    const delim = values.d ? values.d[0] : '\t';
    if ([...delim].length !== 1) {
        ctx.err("cut: the delimiter must be a single character\nTry 'cut --help' for more information.\n");
        return 1;
    }
    const selected = (i) => ranges.some(([a, b]) => i >= a && i <= b) !== !!opts.C;
    const outDelim = values.O ? values.O[0] : (which === 'f' ? delim : '');
    const inputs = readAll(ctx, operands, (name, text) => `cut: ${name}: ${text}\n`);
    let code = 0;
    let out = '';
    for (const input of inputs) {
        if (input.text === null) {
            code = 1;
            continue;
        }
        for (const line of plainLines(input.text)) {
            if (which === 'f') {
                if (!line.includes(delim)) {
                    if (!opts.s) {
                        out += line + '\n';
                    }
                    continue;
                }
                out += line.split(delim).filter((f, i) => selected(i + 1)).join(outDelim) + '\n';
            } else {
                const chars = [...line];
                const parts = [];
                let run = '';
                chars.forEach((ch, i) => {
                    if (selected(i + 1)) {
                        run += ch;
                    } else if (run !== '') {
                        parts.push(run);
                        run = '';
                    }
                });
                if (run !== '') {
                    parts.push(run);
                }
                out += parts.join(outDelim) + '\n';
            }
        }
    }
    ctx.out(out);
    return code;
};

const TR_CLASSES = {
    lower: 'abcdefghijklmnopqrstuvwxyz', upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', digit: '0123456789',
    space: ' \t\n\r\f\v', blank: ' \t', punct: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~',
};
TR_CLASSES.alpha = TR_CLASSES.upper + TR_CLASSES.lower;
TR_CLASSES.alnum = TR_CLASSES.digit + TR_CLASSES.alpha;
TR_CLASSES.xdigit = '0123456789ABCDEFabcdef';

/**
 * Expand a set of tr into its characters.
 *
 * @param {string} set
 * @returns {string[]}
 */
const trSet = (set) => {
    const chars = [];
    const esc = {n: '\n', t: '\t', r: '\r', '\\': '\\', f: '\f', v: '\v', a: '\x07', b: '\b'};
    for (let i = 0; i < set.length; i++) {
        const cls = /^\[:([a-z]+):\]/.exec(set.slice(i));
        if (cls && TR_CLASSES[cls[1]]) {
            chars.push(...TR_CLASSES[cls[1]]);
            i += cls[0].length - 1;
            continue;
        }
        let c = set[i];
        if (c === '\\' && i + 1 < set.length) {
            const oct = /^[0-7]{1,3}/.exec(set.slice(i + 1));
            if (oct) {
                c = String.fromCharCode(parseInt(oct[0], 8));
                i += oct[0].length;
            } else {
                c = esc[set[i + 1]] ?? set[i + 1];
                i++;
            }
        }
        if (set[i + 1] === '-' && i + 2 < set.length) {
            let end = set[i + 2];
            let skip = 2;
            if (end === '\\' && i + 3 < set.length) {
                end = esc[set[i + 3]] ?? set[i + 3];
                skip = 3;
            }
            for (let k = c.codePointAt(0); k <= end.codePointAt(0); k++) {
                chars.push(String.fromCodePoint(k));
            }
            i += skip;
            continue;
        }
        chars.push(c);
    }
    return chars;
};

/**
 * The tr command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const tr = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {
        flags: 'dscCt', 'long': {'--delete': 'd', '--squeeze-repeats': 's', '--complement': 'c', '--truncate-set1': 't'},
    });
    if (bad) {
        ctx.err(badOption('tr', bad));
        return 1;
    }
    const need = opts.d && opts.s ? 2 : (opts.d || (opts.s && operands.length < 2) ? 1 : 2);
    if (operands.length < need) {
        ctx.err(operands.length === 0 ? "tr: missing operand\nTry 'tr --help' for more information.\n"
            : `tr: missing operand after ${qa(operands[0])}\nTwo strings must be given when translating.\n` +
            "Try 'tr --help' for more information.\n");
        return 1;
    }
    if (operands.length > need && !(need === 1 && opts.s && !opts.d)) {
        ctx.err(`tr: extra operand ${qa(operands[need])}\nTry 'tr --help' for more information.\n`);
        return 1;
    }
    const complement = opts.c || opts.C;
    const set1 = trSet(operands[0]);
    const in1 = new Set(set1);
    const member = (ch) => in1.has(ch) !== !!complement;
    const text = ctx.stdin;
    let out = '';
    if (opts.d) {
        const squeeze = opts.s ? new Set(trSet(operands[1])) : null;
        for (const ch of text) {
            if (member(ch)) {
                continue;
            }
            if (squeeze && squeeze.has(ch) && out.endsWith(ch)) {
                continue;
            }
            out += ch;
        }
        ctx.out(out);
        return 0;
    }
    let map = null;
    let squeezeSet = new Set(set1);
    if (operands.length >= 2) {
        const set2 = trSet(operands[1]);
        map = new Map();
        if (complement) {
            map.default = set2[set2.length - 1];
        } else {
            set1.forEach((c, i) => {
                if (i < set2.length || !opts.t) {
                    map.set(c, set2[Math.min(i, set2.length - 1)]);
                }
            });
        }
        squeezeSet = new Set(set2);
    }
    let last = null;
    for (const ch of text) {
        let o = ch;
        if (map) {
            if (complement) {
                o = member(ch) ? map.default : ch;
            } else if (map.has(ch)) {
                o = map.get(ch);
            }
        }
        if (opts.s && o === last && (map ? squeezeSet.has(o) : member(o))) {
            continue;
        }
        out += o;
        last = o;
    }
    ctx.out(out);
    return 0;
};

/**
 * The tee command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const tee = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {flags: 'ai', 'long': {'--append': 'a'}});
    if (bad) {
        ctx.err(badOption('tee', bad));
        return 1;
    }
    const text = ctx.stdin;
    let code = 0;
    for (const name of operands) {
        try {
            ctx.vfs.writeFile(name, ctx.shell.cwd, text, !!opts.a);
        } catch (e) {
            if (!(e instanceof FsError) || e.code === 'EDQUOT' && !e.userQuota) {
                throw e;
            }
            ctx.err(`tee: ${name}: ${ERRORS[e.code]}\n`);
            code = 1;
        }
    }
    ctx.out(text);
    return code;
};

/**
 * The seq command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const seq = (ctx) => {
    let sep = '\n';
    let equal = false;
    let format = null;
    const nums = [];
    const args = ctx.args;
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (/^-?(\d+\.?\d*|\.\d+)$/.test(a) || nums.length) {
            nums.push(a);
        } else if (a === '-s' || a === '--separator') {
            sep = args[++i] ?? '';
        } else if (a.startsWith('-s')) {
            sep = a.slice(2);
        } else if (a === '-w' || a === '--equal-width') {
            equal = true;
        } else if (a === '-f' || a === '--format') {
            format = args[++i] ?? '';
        } else if (a.startsWith('-') && a.length > 1) {
            ctx.err(badOption('seq', a));
            return 1;
        } else {
            nums.push(a);
        }
    }
    if (!nums.length) {
        ctx.err("seq: missing operand\nTry 'seq --help' for more information.\n");
        return 1;
    }
    if (nums.length > 3) {
        ctx.err(`seq: extra operand ${qa(nums[3])}\nTry 'seq --help' for more information.\n`);
        return 1;
    }
    for (const n of nums) {
        if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(n)) {
            ctx.err(`seq: invalid floating point argument: ${qc(n)}\nTry 'seq --help' for more information.\n`);
            return 1;
        }
    }
    const [first, inc, last] = nums.length === 1 ? ['1', '1', nums[0]] : nums.length === 2 ? [nums[0], '1', nums[1]] : nums;
    if (Number(inc) === 0) {
        ctx.err(`seq: invalid Zero increment value: ${qc(inc)}\nTry 'seq --help' for more information.\n`);
        return 1;
    }
    const decimals = (s) => (s.includes('.') ? s.split('.')[1].length : 0);
    const prec = Math.max(decimals(first), decimals(inc));
    const a = Number(first);
    const step = Number(inc);
    const b = Number(last);
    const values = [];
    for (let k = 0; ; k++) {
        const v = a + k * step;
        if ((step > 0 && v > b + 1e-10) || (step < 0 && v < b - 1e-10)) {
            break;
        }
        values.push(v);
        ctx.shell.step();
    }
    let texts = values.map((v) => (format ? format.replace(/%(\.\d+)?[gfe]/, (m, p) => (p ? v.toFixed(Number(p.slice(1)))
        : String(v))) : v.toFixed(prec)));
    if (equal) {
        const w = Math.max(...texts.map((t) => t.length));
        texts = texts.map((t) => (t.startsWith('-') ? '-' + t.slice(1).padStart(w - 1, '0') : t.padStart(w, '0')));
    }
    if (texts.length) {
        ctx.out(texts.join(sep) + '\n');
    }
    return 0;
};

/**
 * The nl command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const nl = (ctx) => {
    const {values, operands, bad} = getopt(ctx.args, {
        withValue: 'bwsnv', 'long': {'--body-numbering': 'b', '--number-width': 'w', '--number-separator': 's'},
    });
    if (bad) {
        ctx.err(badOption('nl', bad));
        return 1;
    }
    const style = values.b ? values.b[0] : 't';
    const width = values.w ? Number(values.w[0]) : 6;
    const sep = values.s ? values.s[0] : '\t';
    const format = values.n ? values.n[0] : 'rn';
    let n = values.v ? Number(values.v[0]) : 1;
    const inputs = readAll(ctx, operands, (name, text) => `nl: ${name}: ${text}\n`);
    let code = 0;
    let out = '';
    for (const input of inputs) {
        if (input.text === null) {
            code = 1;
            continue;
        }
        for (const line of plainLines(input.text)) {
            const number = style === 'a' || (style === 't' && line !== '');
            if (!number) {
                out += ' '.repeat(width + sep.length) + line + '\n';
                continue;
            }
            const s = String(n++);
            let shown = s.padStart(width);
            if (format === 'ln') {
                shown = s.padEnd(width);
            } else if (format === 'rz') {
                shown = s.padStart(width, '0');
            }
            out += shown + sep + line + '\n';
        }
    }
    ctx.out(out);
    return code;
};

/**
 * The rev command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const rev = (ctx) => {
    const inputs = readAll(ctx, ctx.args, (name, text) => `rev: cannot open ${name}: ${text}\n`);
    let code = 0;
    for (const input of inputs) {
        if (input.text === null) {
            code = 1;
            continue;
        }
        ctx.out(withEnds(input.text).map((l) => {
            const nl = l.endsWith('\n');
            return [...(nl ? l.slice(0, -1) : l)].reverse().join('') + (nl ? '\n' : '');
        }).join(''));
    }
    return code;
};

/**
 * Hunks of changes between two lists of lines.
 *
 * @param {string[]} a
 * @param {string[]} b
 * @param {Function} key comparison key of a line
 * @returns {Array<{a0: number, a1: number, b0: number, b1: number}>} half-open ranges
 */
const changes = (a, b, key) => {
    const match = matchLines(a.map(key), b.map(key));
    const hunks = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        if (i < a.length && match[i] === j) {
            i++;
            j++;
            continue;
        }
        const a0 = i;
        const b0 = j;
        while (i < a.length && match[i] === -1) {
            i++;
        }
        const next = i < a.length ? match[i] : b.length;
        j = Math.max(j, next);
        hunks.push({a0, a1: i, b0, b1: j});
    }
    return hunks;
};

/**
 * A line of diff output with the "No newline" marker when needed.
 *
 * @param {string} prefix
 * @param {string} line with its line end
 * @returns {string}
 */
const diffLine = (prefix, line) => (line.endsWith('\n') ? prefix + line : `${prefix}${line}\n\\ No newline at end of file\n`);

/**
 * Normal diff format.
 *
 * @param {string[]} a
 * @param {string[]} b
 * @param {Array} hunks
 * @returns {string}
 */
const normalDiff = (a, b, hunks) => {
    const range = (x0, x1) => (x1 - x0 <= 1 ? String(x1 - x0 === 1 ? x1 : x0) : `${x0 + 1},${x1}`);
    let out = '';
    for (const h of hunks) {
        const op = h.a0 === h.a1 ? 'a' : (h.b0 === h.b1 ? 'd' : 'c');
        out += `${range(h.a0, h.a1)}${op}${range(h.b0, h.b1)}\n`;
        out += a.slice(h.a0, h.a1).map((l) => diffLine('< ', l)).join('');
        if (op === 'c') {
            out += '---\n';
        }
        out += b.slice(h.b0, h.b1).map((l) => diffLine('> ', l)).join('');
    }
    return out;
};

/**
 * Unified diff hunks (without the file header).
 *
 * @param {string[]} a
 * @param {string[]} b
 * @param {Array} hunks
 * @param {number} context
 * @returns {string}
 */
export const unifiedHunks = (a, b, hunks, context) => {
    const groups = [];
    for (const h of hunks) {
        const g = groups[groups.length - 1];
        if (g && h.a0 - g[g.length - 1].a1 <= 2 * context) {
            g.push(h);
        } else {
            groups.push([h]);
        }
    }
    let out = '';
    for (const g of groups) {
        const first = g[0];
        const last = g[g.length - 1];
        const a0 = Math.max(0, first.a0 - context);
        const a1 = Math.min(a.length, last.a1 + context);
        const b0 = Math.max(0, first.b0 - context);
        const b1 = Math.min(b.length, last.b1 + context);
        const range = (x0, x1) => (x1 - x0 === 1 ? String(x0 + 1) : `${x1 - x0 === 0 ? x0 : x0 + 1},${x1 - x0}`);
        out += `@@ -${range(a0, a1)} +${range(b0, b1)} @@\n`;
        let i = a0;
        for (const h of g) {
            out += a.slice(i, h.a0).map((l) => diffLine(' ', l)).join('');
            out += a.slice(h.a0, h.a1).map((l) => diffLine('-', l)).join('');
            out += b.slice(h.b0, h.b1).map((l) => diffLine('+', l)).join('');
            i = h.a1;
        }
        out += a.slice(i, a1).map((l) => diffLine(' ', l)).join('');
    }
    return out;
};

/**
 * The diff command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const diff = (ctx) => {
    const {opts, values, operands, bad} = getopt(ctx.args, {
        flags: 'uqirwbBsN', withValue: 'U',
        'long': {'--unified': 'u', '--brief': 'q', '--ignore-case': 'i', '--recursive': 'r', '--ignore-all-space': 'w',
            '--ignore-space-change': 'b', '--report-identical-files': 's', '--new-file': 'N'},
    });
    if (bad) {
        ctx.err(`diff: ${bad.startsWith('--') ? `unrecognized option '${bad}'` : `invalid option -- '${bad.slice(1)}'`}\n` +
            'diff: Try \'diff --help\' for more information.\n');
        return 2;
    }
    if (operands.length !== 2) {
        ctx.err(operands.length < 2 ? `diff: missing operand after ${qa(operands[operands.length - 1] ?? 'diff')}\n` +
            "diff: Try 'diff --help' for more information.\n"
            : `diff: extra operand ${qa(operands[2])}\ndiff: Try 'diff --help' for more information.\n`);
        return 2;
    }
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    const context = values.U ? Number(values.U[0]) : 3;
    const unified = opts.u || values.U;
    const key = (l) => {
        let k = l;
        if (opts.i) {
            k = k.toLowerCase();
        }
        if (opts.w) {
            k = k.replace(/\s+/g, '');
        } else if (opts.b) {
            k = k.replace(/[ \t]+/g, ' ').replace(/ (\n?)$/, '$1');
        }
        return k;
    };
    let status = 0;
    const read = (path, node) => {
        if (node === null) {
            return '';
        }
        if (path === '-') {
            return ctx.stdin;
        }
        if (!vfs.can(node, 4)) {
            throw new FsError('EACCES', path);
        }
        return node.content;
    };
    const compareFiles = (pa, na, pb, nb, header) => {
        const ta = read(pa, na);
        const tb = read(pb, nb);
        if (ta === tb && na && nb) {
            if (opts.s) {
                ctx.out(`Files ${pa} and ${pb} are identical\n`);
            }
            return;
        }
        const a = splitLines(ta);
        const b = splitLines(tb);
        const hunks = changes(a, b, key);
        if (!hunks.length) {
            return;
        }
        status = Math.max(status, 1);
        if (opts.q) {
            ctx.out(`Files ${pa} and ${pb} differ\n`);
            return;
        }
        if (header) {
            ctx.out(header);
        }
        if (unified) {
            const stamp = (node) => (node ? `${strftime(node.mtime, '%Y-%m-%d %H:%M:%S')}.000000000 +0000`
                : '1970-01-01 00:00:00.000000000 +0000');
            ctx.out(`--- ${pa}\t${stamp(na)}\n+++ ${pb}\t${stamp(nb)}\n${unifiedHunks(a, b, hunks, context)}`);
        } else {
            ctx.out(normalDiff(a, b, hunks));
        }
    };
    const compareDirs = (pa, da, pb, db) => {
        const names = [...new Set([...da.children.keys(), ...db.children.keys()])].sort(compareBytes);
        for (const name of names) {
            sh.step();
            const ca = da.children.get(name);
            const cb = db.children.get(name);
            const qa2 = `${pa.replace(/\/$/, '')}/${name}`;
            const qb2 = `${pb.replace(/\/$/, '')}/${name}`;
            if (!ca || !cb) {
                if (opts.N && (ca || cb).type === 'file') {
                    compareFiles(qa2, ca || null, qb2, cb || null, `diff ${flagText()}${qa2} ${qb2}\n`);
                    continue;
                }
                ctx.out(`Only in ${ca ? pa.replace(/\/$/, '') : pb.replace(/\/$/, '')}: ${name}\n`);
                status = Math.max(status, 1);
                continue;
            }
            if (ca.type === 'dir' && cb.type === 'dir') {
                if (opts.r) {
                    compareDirs(qa2, ca, qb2, cb);
                } else {
                    ctx.out(`Common subdirectories: ${qa2} and ${qb2}\n`);
                }
                continue;
            }
            if (ca.type === 'dir' || cb.type === 'dir') {
                ctx.out(`File ${qa2} is a ${ca.type === 'dir' ? 'directory' : 'regular file'} while file ${qb2} is a ` +
                    `${cb.type === 'dir' ? 'directory' : 'regular file'}\n`);
                status = Math.max(status, 1);
                continue;
            }
            compareFiles(qa2, ca, qb2, cb, opts.q ? '' : `diff ${flagText()}${qa2} ${qb2}\n`);
        }
    };
    const flagText = () => ctx.args.filter((a) => a.startsWith('-') && a !== '-').map((a) => `${a} `).join('');
    try {
        let [pa, pb] = operands;
        const node = (p) => (p === '-' ? {type: 'file', content: ctx.stdin} : vfs.get(p, sh.cwd));
        let na = node(pa);
        let nb = node(pb);
        if (na.type === 'dir' && nb.type === 'dir') {
            compareDirs(pa, na, pb, nb);
            return status;
        }
        if (na.type === 'dir') {
            pa = `${pa.replace(/\/$/, '')}/${pb.split('/').pop()}`;
            na = vfs.get(pa, sh.cwd);
        } else if (nb.type === 'dir') {
            pb = `${pb.replace(/\/$/, '')}/${pa.split('/').pop()}`;
            nb = vfs.get(pb, sh.cwd);
        }
        compareFiles(pa, na, pb, nb, '');
    } catch (e) {
        if (!(e instanceof FsError)) {
            throw e;
        }
        ctx.err(`diff: ${e.path}: ${ERRORS[e.code]}\n`);
        return 2;
    }
    return status;
};

export const text2Commands = {
    head: (ctx) => headTail(ctx, false),
    tail: (ctx) => headTail(ctx, true),
    sort, uniq, cut, tr, tee, seq, nl, rev, diff,
};
