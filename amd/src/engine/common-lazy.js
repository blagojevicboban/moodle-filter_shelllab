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
 * Helpers shared by the commands: option parsing and quoting of file names in messages like GNU coreutils.
 *
 * @module     filter_shelllab/engine/common-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

/**
 * Parse short options (combined, like -la) and a few long ones.
 *
 * @param {string[]} args
 * @param {Object} spec {flags: 'alh', withValue: 'em', long: {'--all': 'a'}}
 * @returns {{opts: Object, values: Object, operands: string[], bad: string|null}}
 */
export const getopt = (args, spec) => {
    const opts = {};
    const values = {};
    const operands = [];
    const flags = spec.flags || '';
    const withValue = spec.withValue || '';
    const long = spec.long || {};
    let bad = null;
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--') {
            operands.push(...args.slice(i + 1));
            break;
        }
        if (a.startsWith('--') && a.length > 2) {
            const [name, value] = a.split(/[=](.*)/s);
            if (long[name] === undefined) {
                bad = bad || a;
                continue;
            }
            const key = long[name];
            if (withValue.includes(key)) {
                const v = value !== undefined ? value : args[++i];
                (values[key] = values[key] || []).push(v);
            }
            opts[key] = true;
            continue;
        }
        if (a.startsWith('-') && a.length > 1 && !(spec.numbers && /^-[0-9]+$/.test(a))) {
            for (let j = 1; j < a.length; j++) {
                const f = a[j];
                if (withValue.includes(f)) {
                    const v = j + 1 < a.length ? a.slice(j + 1) : args[++i];
                    (values[f] = values[f] || []).push(v);
                    opts[f] = true;
                    break;
                }
                if (!flags.includes(f)) {
                    bad = bad || `-${f}`;
                    continue;
                }
                opts[f] = true;
            }
            continue;
        }
        operands.push(a);
    }
    return {opts, values, operands, bad};
};

/**
 * Message for an invalid option, as GNU tools print it.
 *
 * @param {string} cmd
 * @param {string} bad
 * @returns {string}
 */
export const badOption = (cmd, bad) => (bad.startsWith('--')
    ? `${cmd}: unrecognized option '${bad}'\n`
    : `${cmd}: invalid option -- '${bad.slice(1)}'\n`) + `Try '${cmd} --help' for more information.\n`;

/**
 * Quote a file name like quoteaf() of coreutils (shell-escape-always): 'name'.
 *
 * @param {string} name
 * @returns {string}
 */
export const qa = (name) => (name.includes("'") ? `"${name}"` : `'${name}'`);

/**
 * Quote like quote() of coreutils in a UTF-8 locale: ‘name’.
 *
 * @param {string} name
 * @returns {string}
 */
export const qc = (name) => `‘${name}’`;

/**
 * Quote like quotef() of coreutils: plain unless the name needs shell quoting.
 *
 * @param {string} name
 * @returns {string}
 */
export const qf = (name) => (/^[A-Za-z0-9_./+,:@%^=-]+$/.test(name) ? name : qa(name));
