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
 * Line diff (longest common subsequence) and three-way merge for git merge, git diff and diff.
 *
 * @module     filter_shelllab/engine/textdiff-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/** Largest table of the LCS; bigger inputs are treated as completely changed. */
const MAX_CELLS = 4000000;

/**
 * Split text into lines, each with its line end (the last line may have none).
 *
 * @param {string} text
 * @returns {string[]}
 */
export const splitLines = (text) => {
    if (text === '') {
        return [];
    }
    const lines = text.split(/(?<=\n)/);
    return lines;
};

/**
 * For every line of a, the index of the matching line of b in a longest common subsequence, or -1.
 *
 * @param {string[]} a
 * @param {string[]} b
 * @returns {number[]}
 */
export const matchLines = (a, b) => {
    const result = new Array(a.length).fill(-1);
    // Common prefix and suffix first: most edits are small.
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) {
        result[start] = start;
        start++;
    }
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
        endA--;
        endB--;
        result[endA] = endB;
    }
    const n = endA - start;
    const m = endB - start;
    if (n === 0 || m === 0 || (n + 1) * (m + 1) > MAX_CELLS) {
        return result;
    }
    const width = m + 1;
    const table = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            table[i * width + j] = a[start + i] === b[start + j]
                ? table[(i + 1) * width + j + 1] + 1
                : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
        }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        if (a[start + i] === b[start + j]) {
            result[start + i] = start + j;
            i++;
            j++;
        } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
            i++;
        } else {
            j++;
        }
    }
    return result;
};

/**
 * Number of added and deleted lines between two texts.
 *
 * @param {string} before
 * @param {string} after
 * @returns {{added: number, deleted: number}}
 */
export const countChanges = (before, after) => {
    const a = splitLines(before);
    const b = splitLines(after);
    const common = matchLines(a, b).filter((x) => x >= 0).length;
    return {added: b.length - common, deleted: a.length - common};
};

const sameLines = (x, y) => x.length === y.length && x.every((line, i) => line === y[i]);

/**
 * Lines with a line end on the last one (conflict markers need it).
 *
 * @param {string[]} lines
 * @returns {string[]}
 */
const withEnd = (lines) => {
    if (lines.length && !lines[lines.length - 1].endsWith('\n')) {
        return lines.slice(0, -1).concat(lines[lines.length - 1] + '\n');
    }
    return lines;
};

/**
 * Resolve one changed chunk of a three-way merge.
 *
 * @param {string[]} cb base lines
 * @param {string[]} co our lines
 * @param {string[]} ct their lines
 * @param {{ours: string, theirs: string}} labels
 * @returns {{lines: string[], conflict: boolean}}
 */
const resolveChunk = (cb, co, ct, labels) => {
    if (sameLines(co, cb)) {
        return {lines: ct, conflict: false};
    }
    if (sameLines(ct, cb) || sameLines(co, ct)) {
        return {lines: co, conflict: false};
    }
    // Zealous: lines both sides added in the same way stay outside the markers.
    let pre = 0;
    while (pre < co.length && pre < ct.length && co[pre] === ct[pre]) {
        pre++;
    }
    let post = 0;
    while (post < co.length - pre && post < ct.length - pre && co[co.length - 1 - post] === ct[ct.length - 1 - post]) {
        post++;
    }
    const lines = [...co.slice(0, pre), `<<<<<<< ${labels.ours}\n`, ...withEnd(co.slice(pre, co.length - post)), '=======\n',
        ...withEnd(ct.slice(pre, ct.length - post)), `>>>>>>> ${labels.theirs}\n`, ...co.slice(co.length - post)];
    return {lines, conflict: true};
};

/**
 * Three-way merge of texts, line by line, with Git style conflict markers.
 *
 * @param {string} base common ancestor
 * @param {string} ours
 * @param {string} theirs
 * @param {{ours: string, theirs: string}} labels text after the <<<<<<< and >>>>>>> markers
 * @returns {{text: string, conflicts: number}}
 */
export const merge3 = (base, ours, theirs, labels) => {
    const b = splitLines(base);
    const o = splitLines(ours);
    const t = splitLines(theirs);
    const mo = matchLines(b, o);
    const mt = matchLines(b, t);
    const out = [];
    let conflicts = 0;
    let i = 0;
    let io = 0;
    let it = 0;
    for (;;) {
        while (i < b.length && mo[i] === io && mt[i] === it) {
            out.push(b[i]);
            i++;
            io++;
            it++;
        }
        if (i >= b.length && io >= o.length && it >= t.length) {
            break;
        }
        // The next base line that both sides kept closes the changed chunk.
        let j = i;
        while (j < b.length && !(mo[j] >= io && mt[j] >= it)) {
            j++;
        }
        const oe = j < b.length ? mo[j] : o.length;
        const te = j < b.length ? mt[j] : t.length;
        const chunk = resolveChunk(b.slice(i, j), o.slice(io, oe), t.slice(it, te), labels);
        out.push(...chunk.lines);
        conflicts += chunk.conflict ? 1 : 0;
        i = j;
        io = oe;
        it = te;
    }
    return {text: out.join(''), conflicts};
};
