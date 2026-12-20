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
 * Runs a differential case in the engine and compares it with the result of real bash.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import {Shell} from '../../amd/src/engine/shell-lazy.js';
import {utf8} from '../../amd/src/engine/sha1-lazy.js';

// Real files are read as UTF-8: bytes that are not (encrypted data) become U+FFFD.
const asRead = (text) => new TextDecoder().decode(utf8(text));

/**
 * Run the lines of a case in a fresh engine.
 *
 * @param {{lines: string[]}} c
 * @returns {{out: string, err: string, code: number, tree: Object}}
 */
export const runCase = (c) => {
    const sh = new Shell();
    let out = '';
    let err = '';
    let code = 0;
    for (const line of c.lines) {
        const r = sh.run(line);
        out += r.out;
        err += r.err;
        code = r.code;
        if (r.exited) {
            break;
        }
    }
    const tree = {};
    for (const [p, e] of Object.entries(sh.dump('/home/student'))) {
        if (/(^|\/)([^/]*\.git|\.gnupg)(\/|$)/.test(p)) {
            continue;
        }
        tree[p] = e.type === 'file' ? {type: e.type, mode: e.mode, content: asRead(e.content)}
            : (e.type === 'link' ? {type: e.type, mode: e.mode, target: e.target} : {type: e.type, mode: e.mode});
    }
    return {out: asRead(out), err: asRead(err), code, tree};
};

/**
 * Remove what may differ for good reasons: the line numbers in bash messages and the dates of ls -l.
 *
 * @param {Object} r
 * @returns {Object}
 */
export const normalise = (r) => {
    const fix = (s) => s
        .replace(/^bash: line \d+: /gm, 'bash: ')
        .replace(/ [A-Z][a-z]{2} [ \d]\d (?:\d\d:\d\d| \d{4}) /g, ' DATE ');
    const tree = {};
    for (const [p, e] of Object.entries(r.tree)) {
        tree[p] = e.type === 'link' ? Object.assign({}, e, {mode: 0o777}) : e;
    }
    return {out: fix(r.out), err: fix(r.err), code: r.code, tree};
};

/**
 * Differences between two results, as readable lines.
 *
 * @param {Object} want real bash
 * @param {Object} got engine
 * @returns {string[]}
 */
export const compareResults = (want, got) => {
    const diffs = [];
    for (const key of ['out', 'err']) {
        if (want[key] !== got[key]) {
            diffs.push(`  ${key}:\n    bash:   ${JSON.stringify(want[key])}\n    engine: ${JSON.stringify(got[key])}`);
        }
    }
    if (want.code !== got.code) {
        diffs.push(`  code: bash ${want.code}, engine ${got.code}`);
    }
    const paths = new Set([...Object.keys(want.tree), ...Object.keys(got.tree)]);
    for (const p of [...paths].sort()) {
        const a = JSON.stringify(want.tree[p]);
        const b = JSON.stringify(got.tree[p]);
        if (a !== b) {
            diffs.push(`  file ${p}:\n    bash:   ${a}\n    engine: ${b}`);
        }
    }
    return diffs;
};
