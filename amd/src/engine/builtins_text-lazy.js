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
 * Text commands: cat, grep, wc; and the translation of POSIX regular expressions (BRE and ERE) to JavaScript.
 *
 * @module     filter_shelllab/engine/builtins_text-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {FsError, ERRORS, byteLength} from './vfs-lazy';
import {getopt, badOption, qf} from './common-lazy';
import {colorOption, useColor} from './builtins_fs-lazy';

const CLASSES = {
    alpha: 'A-Za-z', digit: '0-9', alnum: 'A-Za-z0-9', upper: 'A-Z', lower: 'a-z', space: ' \\t\\n\\r\\f\\v',
    blank: ' \\t', punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9A-Fa-f', cntrl: '\\x00-\\x1f\\x7f', print: ' -~', graph: '!-~',
};
const SPECIAL_JS = /[\\^$.*+?()[\]{}|/]/;

/**
 * Translate a bracket expression starting at pattern[i] ('[').
 *
 * @param {string} p
 * @param {number} i
 * @returns {{src: string, end: number}|null} null when the bracket is not closed
 */
const bracket = (p, i) => {
    let j = i + 1;
    let src = '[';
    if (p[j] === '^' || p[j] === '!') {
        src += '^';
        j++;
    }
    if (p[j] === ']') {
        src += '\\]';
        j++;
    }
    while (j < p.length && p[j] !== ']') {
        if (p.startsWith('[:', j)) {
            const close = p.indexOf(':]', j + 2);
            const name = close > 0 ? p.slice(j + 2, close) : '';
            if (CLASSES[name] === undefined) {
                throw new Error('class');
            }
            src += CLASSES[name];
            j = close + 2;
            continue;
        }
        const c = p[j];
        src += c === '\\' || c === '[' || c === '^' || (c === '-' && (p[j + 1] === ']')) ? `\\${c}` : c;
        j++;
    }
    if (j >= p.length) {
        return null;
    }
    return {src: src + ']', end: j + 1};
};

/**
 * Translate a POSIX regular expression to the source of a JavaScript RegExp.
 *
 * @param {string} p pattern
 * @param {boolean} extended ERE (grep -E) instead of BRE
 * @returns {string}
 */
export const posixToJs = (p, extended) => {
    let src = '';
    let atStart = true;
    for (let i = 0; i < p.length; i++) {
        const c = p[i];
        const wasStart = atStart;
        atStart = false;
        if (c === '[') {
            const b = bracket(p, i);
            if (!b) {
                throw new Error('bracket');
            }
            src += b.src;
            i = b.end - 1;
            continue;
        }
        if (c === '\\') {
            const n = p[i + 1];
            i++;
            if (n === undefined) {
                throw new Error('trailing');
            }
            if (!extended && '(){}|+?'.includes(n)) {
                src += n;
                if (n === '(' || n === '|') {
                    atStart = true;
                }
            } else if (n === '<' || n === '>') {
                src += '\\b';
            } else if ('wWsSbB'.includes(n)) {
                src += `\\${n}`;
            } else if (/[0-9]/.test(n)) {
                src += `\\${n}`;
            } else {
                src += SPECIAL_JS.test(n) ? `\\${n}` : n;
            }
            continue;
        }
        if (c === '^') {
            src += wasStart || extended ? '^' : '\\^';
            atStart = true;
            continue;
        }
        if (c === '$') {
            const rest = p.slice(i + 1);
            const atEnd = rest === '' || (!extended && (rest.startsWith('\\)') || rest.startsWith('\\|'))) ||
                (extended && (rest.startsWith(')') || rest.startsWith('|')));
            src += atEnd || extended ? '$' : '\\$';
            continue;
        }
        if (c === '*') {
            src += wasStart ? '\\*' : '*';
            continue;
        }
        if (extended && '(){}|+?'.includes(c)) {
            if (c === '{' && !/^\{[0-9]*(,[0-9]*)?\}/.test(p.slice(i))) {
                src += '\\{';
                continue;
            }
            src += c;
            if (c === '(' || c === '|') {
                atStart = true;
            }
            continue;
        }
        if (c === '/' || '(){}|+?'.includes(c)) {
            src += `\\${c}`;
            continue;
        }
        src += c;
    }
    return src;
};

/**
 * Read the inputs of a text command: files, or stdin when there are none ("-" is stdin too).
 *
 * @param {Object} ctx
 * @param {string} cmd name for messages
 * @param {string[]} names
 * @returns {Array<{name: string, text: string|null, stdin: boolean}>} text null when reading failed (message printed)
 */
const readInputs = (ctx, cmd, names) => {
    if (!names.length) {
        return [{name: '-', text: ctx.stdin, stdin: true}];
    }
    return names.map((name) => {
        if (name === '-') {
            return {name, text: ctx.stdin, stdin: true};
        }
        try {
            return {name, text: ctx.vfs.readFile(name, ctx.shell.cwd), stdin: false};
        } catch (e) {
            if (e instanceof FsError) {
                ctx.err(`${cmd}: ${qf(name)}: ${ERRORS[e.code]}\n`);
                return {name, text: null, stdin: false};
            }
            throw e;
        }
    });
};

/**
 * Split text into lines without their line ends (a last line without a newline counts).
 *
 * @param {string} text
 * @returns {string[]}
 */
const lines = (text) => {
    if (text === '') {
        return [];
    }
    const parts = text.split('\n');
    if (parts[parts.length - 1] === '') {
        parts.pop();
    }
    return parts;
};

/**
 * The cat command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const cat = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {flags: 'nbEAs', 'long': {'--number': 'n'}});
    if (bad) {
        ctx.err(badOption('cat', bad));
        return 1;
    }
    let code = 0;
    let n = 0;
    for (const input of readInputs(ctx, 'cat', operands)) {
        if (input.text === null) {
            code = 1;
            continue;
        }
        let text = input.text;
        if (opts.n || opts.b || opts.E || opts.A) {
            const parts = text.split(/(?<=\n)/);
            const eol = (opts.E || opts.A) ? '$\n' : '\n';
            const out = [];
            for (const line of parts) {
                const body = line.endsWith('\n') ? line.slice(0, -1) : line;
                if (opts.b ? body !== '' : opts.n) {
                    n++;
                    out.push(`${String(n).padStart(6)}\t`);
                }
                out.push(body + (line.endsWith('\n') ? eol : ''));
            }
            text = out.join('');
        }
        ctx.out(text);
        ctx.shell.step();
    }
    return code;
};

/**
 * The grep command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const grep = (ctx) => {
    const color = colorOption(ctx.args);
    const {opts, values, operands, bad} = getopt(color.args, {
        flags: 'ivncElqoFwxhHrRs',
        withValue: 'e',
        'long': {'--ignore-case': 'i', '--invert-match': 'v', '--line-number': 'n', '--count': 'c',
            '--extended-regexp': 'E', '--files-with-matches': 'l', '--quiet': 'q', '--only-matching': 'o',
            '--fixed-strings': 'F', '--word-regexp': 'w', '--line-regexp': 'x', '--recursive': 'r', '--regexp': 'e'},
    });
    if (bad) {
        ctx.err(`grep: ${bad.startsWith('--') ? `unrecognized option '${bad}'` : `invalid option -- '${bad.slice(1)}'`}\n` +
            "Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.\n");
        return 2;
    }
    const files = operands.slice();
    let patterns = values.e;
    if (!patterns) {
        if (!files.length) {
            ctx.err("Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.\n");
            return 2;
        }
        patterns = [files.shift()];
    }
    patterns = patterns.flatMap((p) => p.split('\n'));
    let regex;
    try {
        const sources = patterns.map((p) => (opts.F ? p.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&') : posixToJs(p, !!opts.E)));
        let body = sources.map((s) => `(?:${s})`).join('|');
        if (opts.x) {
            body = `^(?:${body})$`;
        } else if (opts.w) {
            body = `(?<![A-Za-z0-9_])(?:${body})(?![A-Za-z0-9_])`;
        }
        regex = new RegExp(body, `${opts.i ? 'i' : ''}gu`);
    } catch (e) {
        ctx.err('grep: Unmatched [, [^, [:, [., or [=\n');
        return 2;
    }
    const recursive = opts.r || opts.R;
    let inputs;
    if (recursive) {
        const names = files.length ? files : ['.'];
        inputs = [];
        for (const name of names) {
            let node;
            try {
                node = ctx.vfs.get(name, ctx.shell.cwd);
            } catch (e) {
                if (e instanceof FsError) {
                    ctx.err(`grep: ${name}: ${ERRORS[e.code]}\n`);
                    inputs.push({name, text: null});
                    continue;
                }
                throw e;
            }
            if (node.type === 'dir') {
                for (const [rel, child] of ctx.vfs.list(node)) {
                    if (child.type === 'file') {
                        const shown = files.length ? `${name.replace(/\/$/, '')}/${rel}` : rel;
                        inputs.push({name: shown, text: ctx.vfs.can(child, 4) ? child.content : null});
                    }
                }
            } else {
                inputs.push({name, text: node.content});
            }
        }
    } else {
        inputs = [];
        const names = files.length ? files : [];
        for (const input of readInputs({...ctx, err: (t) => ctx.err(t.replace(/^cat: /, 'grep: '))}, 'grep', names)) {
            inputs.push(input);
        }
    }
    const colored = useColor(ctx, color.when, false);
    const sgr = (code, text) => (colored ? `[${code}m[K${text}[m[K` : text);
    const sep = sgr('36', ':');
    const many = (inputs.length > 1 || recursive) && !opts.h;
    const showName = opts.H || many;
    let matched = false;
    let error = inputs.some((x) => x.text === null);
    let out = '';
    for (const input of inputs) {
        if (input.text === null) {
            continue;
        }
        const label = input.stdin ? '(standard input)' : input.name;
        let count = 0;
        const all = lines(input.text);
        for (let i = 0; i < all.length; i++) {
            ctx.shell.step();
            const line = all[i];
            regex.lastIndex = 0;
            const hit = regex.test(line);
            if (hit === !!opts.v) {
                continue;
            }
            count++;
            matched = true;
            if (opts.q) {
                return 0;
            }
            if (opts.l || opts.c) {
                continue;
            }
            const prefix = (showName ? sgr('35', label) + sep : '') + (opts.n ? sgr('32', String(i + 1)) + sep : '');
            if (opts.o && !opts.v) {
                regex.lastIndex = 0;
                for (const m of line.matchAll(regex)) {
                    if (m[0] !== '') {
                        out += `${prefix}${sgr('01;31', m[0])}\n`;
                    }
                }
            } else if (colored && !opts.v) {
                regex.lastIndex = 0;
                out += `${prefix}${line.replace(regex, (m) => (m === '' ? m : sgr('01;31', m)))}\n`;
            } else {
                out += `${prefix}${line}\n`;
            }
        }
        if (opts.c) {
            out += `${showName ? sgr('35', label) + sep : ''}${count}\n`;
        } else if (opts.l && count) {
            out += `${sgr('35', label)}\n`;
        }
    }
    ctx.out(out);
    if (error && !(opts.q && matched)) {
        return 2;
    }
    return matched ? 0 : 1;
};

/**
 * The wc command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const wc = (ctx) => {
    const {opts, operands, bad} = getopt(ctx.args, {
        flags: 'lwcm',
        'long': {'--lines': 'l', '--words': 'w', '--bytes': 'c', '--chars': 'm'},
    });
    if (bad) {
        ctx.err(badOption('wc', bad));
        return 1;
    }
    const show = opts.l || opts.w || opts.c || opts.m ? opts : {l: true, w: true, c: true};
    const keys = ['l', 'w', 'm', 'c'].filter((k) => show[k]);
    const inputs = readInputs(ctx, 'wc', operands);
    const counts = inputs.map((input) => {
        if (input.text === null) {
            return null;
        }
        const t = input.text;
        return {
            l: (t.match(/\n/g) || []).length,
            w: (t.match(/[^ \t\n\r\f\v]+/g) || []).length,
            m: [...t].length,
            c: byteLength(t),
        };
    });
    // Width rules of GNU wc: one count of one input is not padded; otherwise the digits of the total size of the
    // regular files, at least 7 when an input is not a regular file (stdin).
    let width = 1;
    if (!(inputs.length === 1 && keys.length === 1) && inputs.length > 0 && counts[0] !== null) {
        let total = 0;
        let min = 1;
        inputs.forEach((input, i) => {
            if (counts[i] === null) {
                return;
            }
            if (input.stdin) {
                min = 7;
            } else {
                total += counts[i].c;
            }
        });
        while (total >= 10) {
            width++;
            total = Math.floor(total / 10);
        }
        width = Math.max(width, min);
    }
    let out = '';
    const row = (c, name) => {
        out += keys.map((k) => String(c[k]).padStart(width)).join(' ') + (name ? ` ${name}` : '') + '\n';
    };
    const sum = {l: 0, w: 0, m: 0, c: 0};
    let code = 0;
    inputs.forEach((input, i) => {
        if (counts[i] === null) {
            code = 1;
            return;
        }
        for (const k of keys) {
            sum[k] += counts[i][k];
        }
        let label = input.stdin ? '-' : input.name;
        if (input.stdin && operands.length === 0) {
            label = '';
        }
        row(counts[i], label);
    });
    if (inputs.length > 1) {
        row(sum, 'total');
    }
    ctx.out(out);
    return code;
};

export const textCommands = {cat, grep, wc};
