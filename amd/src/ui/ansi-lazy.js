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
 * Split terminal output with ANSI SGR escape sequences into text segments with CSS classes.
 *
 * @module     filter_shelllab/ui/ansi-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-control-regex */

/**
 * CSS classes of an SGR state.
 *
 * @param {{bold: boolean, fg: number|null, bg: number|null}} st
 * @returns {string}
 */
const classesOf = (st) => {
    const out = [];
    if (st.bold) {
        out.push('shelllab-bold');
    }
    if (st.fg !== null) {
        out.push(`shelllab-fg${st.fg}`);
    }
    if (st.bg !== null) {
        out.push(`shelllab-bg${st.bg}`);
    }
    return out.join(' ');
};

/**
 * Apply the parameters of one SGR sequence (ESC [ ... m) to a state.
 *
 * @param {Object} st
 * @param {string} params
 */
const applySgr = (st, params) => {
    const codes = params === '' ? [0] : params.split(';').map(Number);
    for (let i = 0; i < codes.length; i++) {
        const c = codes[i];
        if (c === 0) {
            st.bold = false;
            st.fg = null;
            st.bg = null;
        } else if (c === 1) {
            st.bold = true;
        } else if (c === 22) {
            st.bold = false;
        } else if (c >= 30 && c <= 37) {
            st.fg = c - 30;
        } else if (c >= 90 && c <= 97) {
            st.fg = c - 90 + 8;
        } else if (c === 39) {
            st.fg = null;
        } else if (c >= 40 && c <= 47) {
            st.bg = c - 40;
        } else if (c === 49) {
            st.bg = null;
        } else if ((c === 38 || c === 48) && codes[i + 1] === 5) {
            // 256 colours: the first 16 map to the palette, the rest are ignored.
            const n = codes[i + 2];
            if (n < 16) {
                st[c === 38 ? 'fg' : 'bg'] = n;
            }
            i += 2;
        }
    }
};

/**
 * Parse text with escape sequences into segments; other control sequences (ESC [ K and the like) are dropped.
 *
 * @param {string} text
 * @param {Object} [state] SGR state carried over from the previous chunk (changed in place)
 * @returns {Array<{text: string, cls: string}>}
 */
export const parseAnsi = (text, state = {bold: false, fg: null, bg: null}) => {
    const out = [];
    const re = /\x1b\[([0-9;?]*)([A-Za-z])/g;
    let last = 0;
    let m;
    const push = (t) => {
        if (t === '') {
            return;
        }
        const cls = classesOf(state);
        const prev = out[out.length - 1];
        if (prev && prev.cls === cls) {
            prev.text += t;
        } else {
            out.push({text: t, cls});
        }
    };
    while ((m = re.exec(text)) !== null) {
        push(text.slice(last, m.index));
        if (m[2] === 'm') {
            applySgr(state, m[1]);
        }
        last = re.lastIndex;
    }
    push(text.slice(last).replace(/\x1b/g, ''));
    return out;
};

/**
 * Text without escape sequences.
 *
 * @param {string} text
 * @returns {string}
 */
export const stripAnsi = (text) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
