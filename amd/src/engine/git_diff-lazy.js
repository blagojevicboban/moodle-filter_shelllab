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
 * Patches as git diff prints them: hunks with the function name of the default funcname rule, the diff --git header
 * with index, mode, new, deleted and renamed files, and the list of changes between two sides with exact renames.
 *
 * A side is a Map path => {hash, mode, content}; the content of work tree files never goes into the object store.
 *
 * @module     filter_shelllab/engine/git_diff-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {matchLines, splitLines, countChanges} from './textdiff-lazy';
import {compareBytes} from './vfs-lazy';

export const ZERO = '0000000000000000000000000000000000000000';

/**
 * Changed ranges between two lists of lines.
 *
 * @param {string[]} a
 * @param {string[]} b
 * @returns {Array<{a0: number, a1: number, b0: number, b1: number}>}
 */
const lineHunks = (a, b) => {
    const match = matchLines(a, b);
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
        j = Math.max(j, i < a.length ? match[i] : b.length);
        hunks.push({a0, a1: i, b0, b1: j});
    }
    return hunks;
};

/**
 * A line of a patch, with the "No newline" marker after a last line without a line end.
 *
 * @param {string} prefix
 * @param {string} line
 * @returns {string}
 */
const patchLine = (prefix, line) => (line.endsWith('\n') ? prefix + line : `${prefix}${line}\n\\ No newline at end of file\n`);

/**
 * The function name of git's default rule: the line starts with a letter, _ or $; at most 80 bytes, trailing space cut.
 *
 * @param {string} line
 * @returns {string|null}
 */
const funcName = (line) => {
    if (!/^[A-Za-z_$]/.test(line)) {
        return null;
    }
    return line.replace(/\n$/, '').slice(0, 80).replace(/\s+$/, '');
};

/**
 * The hunks of a patch between two texts.
 *
 * @param {string} before
 * @param {string} after
 * @param {number} [context=3]
 * @returns {string}
 */
export const gitHunks = (before, after, context = 3) => {
    const a = splitLines(before);
    const b = splitLines(after);
    const groups = [];
    for (const h of lineHunks(a, b)) {
        const g = groups[groups.length - 1];
        if (g && h.a0 - g[g.length - 1].a1 <= 2 * context) {
            g.push(h);
        } else {
            groups.push([h]);
        }
    }
    let out = '';
    let func = '';
    let searchedTo = -1;
    for (const g of groups) {
        const first = g[0];
        const last = g[g.length - 1];
        const a0 = Math.max(0, first.a0 - context);
        const a1 = Math.min(a.length, last.a1 + context);
        const b0 = Math.max(0, first.b0 - context);
        const b1 = Math.min(b.length, last.b1 + context);
        // The function line is searched backwards down to the start of the previous hunk; without a match the
        // previous name stays.
        for (let l = a0 - 1; l > searchedTo && l >= 0; l--) {
            const name = funcName(a[l]);
            if (name !== null) {
                func = name;
                break;
            }
        }
        searchedTo = a0 - 1;
        const range = (x0, x1) => (x1 - x0 === 1 ? String(x0 + 1) : `${x1 - x0 === 0 ? x0 : x0 + 1},${x1 - x0}`);
        out += `@@ -${range(a0, a1)} +${range(b0, b1)} @@${func ? ` ${func}` : ''}\n`;
        let i = a0;
        for (const h of g) {
            out += a.slice(i, h.a0).map((l) => patchLine(' ', l)).join('');
            out += a.slice(h.a0, h.a1).map((l) => patchLine('-', l)).join('');
            out += b.slice(h.b0, h.b1).map((l) => patchLine('+', l)).join('');
            i = h.a1;
        }
        out += a.slice(i, a1).map((l) => patchLine(' ', l)).join('');
    }
    return out;
};

/**
 * Changes between two sides, with exact renames, sorted by path.
 *
 * @param {Map} before path => {hash, mode, content}
 * @param {Map} after
 * @param {boolean} [renames=true]
 * @returns {Array<Object>} {path, from?, status, added, deleted, a, b}
 */
export const sideChanges = (before, after, renames = true) => {
    const list = [];
    for (const path of new Set([...before.keys(), ...after.keys()])) {
        const a = before.get(path);
        const b = after.get(path);
        if (a && b && a.hash === b.hash && a.mode === b.mode) {
            continue;
        }
        const c = countChanges(a ? a.content : '', b ? b.content : '');
        let status = 'M';
        if (!a) {
            status = 'A';
        } else if (!b) {
            status = 'D';
        }
        list.push({path, status, added: c.added, deleted: c.deleted, a, b,
            oldMode: a && a.mode, newMode: b && b.mode});
    }
    if (renames) {
        for (const d of list.filter((x) => x.status === 'D').sort((x, y) => compareBytes(x.path, y.path))) {
            const adds = list.filter((x) => x.status === 'A' && x.b.hash === d.a.hash)
                .sort((x, y) => compareBytes(x.path, y.path));
            const add = adds[0];
            if (add) {
                add.status = 'R';
                add.from = d.path;
                add.a = d.a;
                add.oldMode = d.a.mode;
                add.added = 0;
                add.deleted = 0;
                list.splice(list.indexOf(d), 1);
            }
        }
    }
    return list.sort((x, y) => compareBytes(x.path, y.path));
};

/**
 * One file of a patch.
 *
 * @param {Object} c a change from sideChanges
 * @param {Function} abbrev id => short id
 * @param {number} [context=3]
 * @returns {string}
 */
export const filePatch = (c, abbrev, context = 3) => {
    const from = c.from ?? c.path;
    let out = `diff --git a/${from} b/${c.path}\n`;
    const hunks = (x, y) => gitHunks(x ? x.content : '', y ? y.content : '', context);
    if (c.status === 'A') {
        out += `new file mode ${c.b.mode}\nindex ${abbrev(ZERO)}..${abbrev(c.b.hash)}\n`;
        const h = hunks(null, c.b);
        return out + (h ? `--- /dev/null\n+++ b/${c.path}\n${h}` : '');
    }
    if (c.status === 'D') {
        out += `deleted file mode ${c.a.mode}\nindex ${abbrev(c.a.hash)}..${abbrev(ZERO)}\n`;
        const h = hunks(c.a, null);
        return out + (h ? `--- a/${from}\n+++ /dev/null\n${h}` : '');
    }
    const modeChanged = c.a.mode !== c.b.mode;
    if (modeChanged) {
        out += `old mode ${c.a.mode}\nnew mode ${c.b.mode}\n`;
    }
    if (c.status === 'R') {
        out += `similarity index 100%\nrename from ${from}\nrename to ${c.path}\n`;
    }
    if (c.a.hash === c.b.hash) {
        return out;
    }
    out += `index ${abbrev(c.a.hash)}..${abbrev(c.b.hash)}${modeChanged ? '' : ` ${c.b.mode}`}\n`;
    return out + `--- a/${from}\n+++ b/${c.path}\n${hunks(c.a, c.b)}`;
};

/**
 * Name-status lines (M\tpath, R100\tfrom\tto).
 *
 * @param {Array} list
 * @returns {string}
 */
export const nameStatus = (list) => list.map((c) => (c.status === 'R' ? `R100\t${c.from}\t${c.path}\n`
    : `${c.status}\t${c.path}\n`)).join('');
