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
 * Glob patterns (file names, case, [[ == ]], ${x#pattern}) as regular expressions.
 *
 * @module     filter_shelllab/engine/glob-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

/**
 * Turn a glob pattern (array of {c, g}) into a RegExp.
 *
 * @param {Array<{c: string, g: boolean}>} chars
 * @param {boolean} [path=true] * and ? do not match a slash (file names); false for case and [[ ]] patterns
 * @param {boolean} [anchored=true]
 * @returns {RegExp}
 */
export const globRegex = (chars, path = true, anchored = true) => {
    let src = '';
    const any = path ? '[^/]' : '[\\s\\S]';
    for (let i = 0; i < chars.length; i++) {
        const {c, g} = chars[i];
        if (g && c === '*') {
            src += `${any}*`;
        } else if (g && c === '?') {
            src += any;
        } else if (g && c === '[') {
            let j = i + 1;
            let cls = '';
            if (j < chars.length && (chars[j].c === '!' || chars[j].c === '^')) {
                cls += '^';
                j++;
            }
            if (j < chars.length && chars[j].c === ']') {
                cls += '\\]';
                j++;
            }
            while (j < chars.length && chars[j].c !== ']') {
                const m = /^\[:([a-z]+):\]/.exec(chars.slice(j).map((x) => x.c).join(''));
                if (m) {
                    const classes = {alpha: 'a-zA-Z', digit: '0-9', alnum: 'a-zA-Z0-9', upper: 'A-Z', lower: 'a-z',
                        space: '\\s', punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9A-Fa-f', blank: ' \\t'};
                    cls += classes[m[1]] ?? '';
                    j += m[0].length;
                    continue;
                }
                cls += chars[j].c === '\\' ? '\\\\' : chars[j].c;
                j++;
            }
            if (j >= chars.length) {
                src += '\\[';
            } else {
                src += `[${cls}]`;
                i = j;
            }
        } else {
            src += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
        }
    }
    return new RegExp(anchored ? `^${src}$` : src, 'u');
};

/**
 * Brace expansion of a word: a{b,c}d and {1..5}, before every other expansion.
 *
 * @param {Object[]} parts word parts
 * @returns {Object[][]} one parts array per resulting word
 */
export const braceExpand = (parts) => {
    const items = [];
    for (const p of parts) {
        if (p.t === 'lit' && !p.q) {
            for (const ch of p.v) {
                items.push({ch});
            }
        } else {
            items.push({part: p});
        }
    }
    if (!items.some((x) => x.ch === '{')) {
        return [parts];
    }
    const toParts = (list) => {
        const out = [];
        for (const x of list) {
            if (x.ch !== undefined) {
                const last = out[out.length - 1];
                if (last && last.t === 'lit' && !last.q && !last.fromPart) {
                    last.v += x.ch;
                } else {
                    out.push({t: 'lit', v: x.ch, q: false});
                }
            } else {
                out.push(x.part);
            }
        }
        return out;
    };
    const sequence = (text) => {
        let m = /^(-?[0-9]+)\.\.(-?[0-9]+)(?:\.\.(-?[0-9]+))?$/.exec(text);
        if (m) {
            const a = Number(m[1]);
            const b = Number(m[2]);
            const step = Math.abs(Number(m[3] || 1)) || 1;
            const width = /^-?0[0-9]/.test(m[1]) || /^-?0[0-9]/.test(m[2]) ? Math.max(m[1].length, m[2].length) : 0;
            const out = [];
            for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? step : -step) {
                const s = String(Math.abs(v)).padStart(width - (v < 0 ? 1 : 0), '0');
                out.push(v < 0 ? `-${s}` : s);
            }
            return out;
        }
        m = /^([a-zA-Z])\.\.([a-zA-Z])(?:\.\.(-?[0-9]+))?$/.exec(text);
        if (m) {
            const a = m[1].charCodeAt(0);
            const b = m[2].charCodeAt(0);
            const step = Math.abs(Number(m[3] || 1)) || 1;
            const out = [];
            for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? step : -step) {
                out.push(String.fromCharCode(v));
            }
            return out;
        }
        return null;
    };
    const expand = (list, from) => {
        for (let i = from; i < list.length; i++) {
            if (list[i].ch !== '{' || (i > 0 && list[i - 1].ch === '$')) {
                continue;
            }
            let depth = 0;
            const commas = [];
            let close = -1;
            for (let j = i; j < list.length; j++) {
                if (list[j].ch === '{') {
                    depth++;
                } else if (list[j].ch === '}') {
                    depth--;
                    if (depth === 0) {
                        close = j;
                        break;
                    }
                } else if (list[j].ch === ',' && depth === 1) {
                    commas.push(j);
                }
            }
            if (close < 0) {
                return [list];
            }
            const pre = list.slice(0, i);
            const post = list.slice(close + 1);
            let alts = null;
            if (commas.length) {
                alts = [];
                let start = i + 1;
                for (const c of [...commas, close]) {
                    alts.push(list.slice(start, c));
                    start = c + 1;
                }
            } else {
                const inner = list.slice(i + 1, close);
                if (inner.every((x) => x.ch !== undefined)) {
                    const seq = sequence(inner.map((x) => x.ch).join(''));
                    if (seq) {
                        alts = seq.map((s) => [...s].map((ch) => ({ch: ch, lit: true})));
                    }
                }
            }
            if (!alts) {
                continue;
            }
            const out = [];
            for (const alt of alts) {
                out.push(...expand([...pre, ...alt, ...post], 0));
            }
            return out;
        }
        return [list];
    };
    return expand(items, 0).map(toParts);
};
