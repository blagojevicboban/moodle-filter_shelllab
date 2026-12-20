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
 * Byte dumps: xxd (2023-10-25) and od (GNU coreutils 9.4, one output type).
 *
 * @module     filter_shelllab/engine/builtins_dump-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {FsError, ERRORS} from './vfs-lazy';
import {utf8, concatBytes, bytesToText} from './sha1-lazy';
import {getopt, badOption} from './common-lazy';
import {readAll, plainLines} from './builtins_text2-lazy';

const XXD_USAGE = 'Usage:\n       xxd [options] [infile [outfile]]\n    or\n       xxd -r [-s [-]offset] [-c cols] [-ps] ' +
    '[infile [outfile]]\n';

const hex = (value, digits) => value.toString(16).padStart(digits, '0');

const printable = (byte) => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '.');

/**
 * Options and file names of xxd, or null when the command line is wrong.
 *
 * @param {string[]} args
 * @returns {Object|null}
 */
const xxdArgs = (args) => {
    const o = {files: []};
    const flags = {'-p': 'p', '-ps': 'p', '-plain': 'p', '-r': 'r', '-revert': 'r', '-u': 'u', '-b': 'b', '-bits': 'b'};
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (flags[a]) {
            o[flags[a]] = true;
            continue;
        }
        const m = /^-([cgls])(.*)$/.exec(a);
        if (m) {
            const text = m[2] !== '' ? m[2] : args[++i];
            const n = /^[+-]?(0x[0-9a-fA-F]+|\d+)$/.test(text || '') ? Number(text.replace(/^[+-]/, '')) : NaN;
            if (Number.isNaN(n)) {
                return null;
            }
            o[m[1]] = text.startsWith('-') ? -n : n;
            continue;
        }
        if (a !== '-' && a.startsWith('-')) {
            return null;
        }
        o.files.push(a);
    }
    return o.files.length > 2 ? null : o;
};

/**
 * The hex dump of xxd.
 *
 * @param {Uint8Array} bytes
 * @param {Object} o options
 * @returns {string}
 */
const xxdDump = (bytes, o) => {
    let start = o.s || 0;
    start = start < 0 ? Math.max(0, bytes.length + start) : Math.min(start, bytes.length);
    const part = bytes.slice(start, o.l === undefined ? bytes.length : start + o.l);
    const digits = (b) => {
        if (o.b) {
            return b.toString(2).padStart(8, '0');
        }
        return o.u ? hex(b, 2).toUpperCase() : hex(b, 2);
    };
    let cols = o.b ? 6 : 16;
    if (o.p) {
        cols = 30;
    }
    cols = o.c > 0 ? o.c : cols;
    let out = '';
    for (let at = 0; at < part.length; at += cols) {
        const row = part.slice(at, at + cols);
        if (o.p) {
            out += Array.from(row, digits).join('') + '\n';
            continue;
        }
        const usual = o.b ? 1 : 2;
        const group = o.g === undefined ? usual : o.g;
        let body = '';
        for (let i = 0; i < cols; i++) {
            if (i === 0 || (group > 0 && i % group === 0)) {
                body += ' ';
            }
            body += i < row.length ? digits(row[i]) : ' '.repeat(o.b ? 8 : 2);
        }
        out += `${hex(start + at, 8)}:${body}  ${Array.from(row, printable).join('')}\n`;
    }
    return out;
};

/**
 * The bytes of a hex dump (xxd -r), plain with -p.
 *
 * @param {string} text
 * @param {Object} o options
 * @returns {Uint8Array}
 */
const xxdRevert = (text, o) => {
    const pairs = (s) => (s.replace(/\s/g, '').match(/^(?:[0-9a-fA-F]{2})*/)[0].match(/../g) || [])
        .map((p) => parseInt(p, 16));
    if (o.p) {
        return new Uint8Array(pairs(text.replace(/[^0-9a-fA-F\s]/g, '')));
    }
    const out = [];
    for (const line of plainLines(text)) {
        const m = /^\s*([0-9a-fA-F]+): ?(.*)$/.exec(line);
        if (!m) {
            continue;
        }
        let at = parseInt(m[1], 16);
        for (const byte of pairs(m[2].split('  ')[0])) {
            while (out.length < at) {
                out.push(0);
            }
            out[at++] = byte;
        }
    }
    return new Uint8Array(out);
};

/**
 * The xxd command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const xxd = (ctx) => {
    const o = xxdArgs(ctx.args);
    if (!o) {
        ctx.err(XXD_USAGE);
        return 1;
    }
    const [source, target] = o.files;
    const input = readAll(ctx, source === undefined ? [] : [source], (name, text) => `xxd: ${name}: ${text}\n`)[0];
    if (input.text === null) {
        return 2;
    }
    const out = o.r ? bytesToText(xxdRevert(input.text, o)) : xxdDump(utf8(input.text), o);
    if (target === undefined || target === '-') {
        ctx.out(out);
        return 0;
    }
    try {
        ctx.vfs.writeFile(target, ctx.shell.cwd, out);
    } catch (e) {
        if (!(e instanceof FsError)) {
            throw e;
        }
        ctx.err(`xxd: ${target}: ${ERRORS[e.code]}\n`);
        return 3;
    }
    return 0;
};

const OD_NAMES = {'0': '\\0', '7': '\\a', '8': '\\b', '9': '\\t', '10': '\\n', '11': '\\v', '12': '\\f', '13': '\\r'};

/** Width of one field of od with its leading space, by type and unit size. */
const OD_WIDTHS = {
    o: {'1': 4, '2': 7, '4': 12}, x: {'1': 3, '2': 5, '4': 9}, u: {'1': 4, '2': 6, '4': 11}, d: {'1': 5, '2': 7, '4': 12},
};

/**
 * One value of od.
 *
 * @param {Uint8Array} unit bytes of the value, little endian
 * @param {{kind: string, size: number}} type
 * @returns {string}
 */
const odField = (unit, type) => {
    if (type.kind === 'c') {
        const b = unit[0];
        const text = OD_NAMES[b] || (b >= 32 && b < 127 ? String.fromCharCode(b) : b.toString(8).padStart(3, '0'));
        return text.padStart(4);
    }
    let value = 0;
    for (let i = unit.length - 1; i >= 0; i--) {
        value = value * 256 + unit[i];
    }
    if (type.kind === 'd' && value >= 256 ** type.size / 2) {
        value -= 256 ** type.size;
    }
    let text = String(value);
    if (type.kind === 'x') {
        text = hex(value, type.size * 2);
    } else if (type.kind === 'o') {
        text = value.toString(8).padStart(Math.ceil(type.size * 8 / 3), '0');
    }
    return text.padStart(OD_WIDTHS[type.kind][type.size]).replace(/^(?! )/, ' ');
};

/**
 * The output type named by -t, or null.
 *
 * @param {string} spec
 * @returns {{kind: string, size: number}|null}
 */
const odType = (spec) => {
    if (spec === 'c') {
        return {kind: 'c', size: 1};
    }
    const m = /^([doux])([124])?$/.exec(spec);
    return m ? {kind: m[1], size: Number(m[2] || 4)} : null;
};

/**
 * The od command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const od = (ctx) => {
    const short = {c: 'c', x: 'x2', b: 'o1', d: 'u2', o: 'o2'};
    const {opts, values, operands, bad} = getopt(ctx.args, {
        flags: 'cxbdov', withValue: 'tAjN',
        'long': {'--format': 't', '--address-radix': 'A', '--skip-bytes': 'j', '--read-bytes': 'N',
            '--output-duplicates': 'v'},
    });
    if (bad) {
        ctx.err(badOption('od', bad));
        return 1;
    }
    const last = (key, fallback) => (values[key] ? values[key][values[key].length - 1] : fallback);
    const specs = [...(values.t || []), ...Object.keys(short).filter((k) => opts[k]).map((k) => short[k])];
    if (specs.length > 1) {
        ctx.err('od: only one output type is supported here\n');
        return 1;
    }
    const spec = specs.length ? specs[0] : 'o2';
    const type = odType(spec);
    if (!type) {
        ctx.err(`od: invalid type string '${spec}'\n`);
        return 1;
    }
    const radix = {o: 8, d: 10, x: 16, n: 0}[last('A', 'o')];
    if (radix === undefined) {
        ctx.err(`od: invalid output address radix '${last('A')[0]}'; it must be one character from [doxn]\n`);
        return 1;
    }
    const skip = Number(last('j', '0'));
    const limit = values.N ? Number(last('N')) : Infinity;
    const inputs = readAll(ctx, operands, (name, text) => `od: ${name}: ${text}\n`);
    const readable = inputs.filter((i) => i.text !== null);
    const code = readable.length === inputs.length ? 0 : 1;
    if (!readable.length) {
        return 1;
    }
    const all = concatBytes(readable.map((i) => utf8(i.text)));
    if (skip > all.length) {
        ctx.err('od: cannot skip past end of combined input\n');
        return 1;
    }
    const bytes = all.slice(skip, limit === Infinity ? all.length : skip + limit);
    const address = (n) => (radix ? n.toString(radix).padStart(radix === 16 ? 6 : 7, '0') : '');
    let out = '';
    let previous = null;
    let starred = false;
    for (let at = 0; at < bytes.length; at += 16) {
        const row = bytes.slice(at, at + 16);
        const key = row.join(',');
        if (!opts.v && key === previous) {
            out += starred ? '' : '*\n';
            starred = true;
            continue;
        }
        previous = key;
        starred = false;
        let line = address(skip + at);
        for (let i = 0; i < row.length; i += type.size) {
            const unit = new Uint8Array(type.size);
            unit.set(row.slice(i, i + type.size));
            line += odField(unit, type);
        }
        out += line + '\n';
    }
    if (radix) {
        out += address(skip + bytes.length) + '\n';
    }
    ctx.out(out);
    return code;
};

export const dumpCommands = {xxd, od};
