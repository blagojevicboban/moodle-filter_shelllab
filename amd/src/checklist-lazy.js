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
 * The checklist of the Check button: the result of the grader with a readable text for every check (the same text as
 * the checklist of the question type).
 *
 * @module     filter_shelllab/checklist-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {ASSERTION_TYPES, grade} from './grader-lazy';

/** Keys of the lang strings of all check types. */
export const CHECK_KEYS = ASSERTION_TYPES.map((type) => `check_${type}`);

/**
 * A readable text of a check without its own label.
 *
 * @param {Object} a assertion
 * @param {Function} t strings
 * @returns {string}
 */
export const describe = (a, t) => {
    const type = String(a.type ?? '');
    const values = ['service', 'package', 'device', 'path', 'user', 'group', 'remote', 'branch', 'into', 'file', 'command', 'tag',
        'expected', 'max']
        .filter((key) => ['string', 'number', 'boolean'].includes(typeof a[key]))
        .map((key) => String(a[key]));
    const name = ASSERTION_TYPES.includes(type) ? t(`check_${type}`) : type;
    return name + (values.length ? `: ${values.join(', ')}` : '');
};

/**
 * The context of the checklist template.
 *
 * @param {Object} snap snapshot of the shell
 * @param {Array<Object>} assertions
 * @param {Function} t strings
 * @returns {Object} {items: [{passed, status, label}], passed, total, done}
 */
export const checklist = (snap, assertions, t) => {
    const result = grade(snap, assertions);
    const items = result.results.map((r) => {
        const a = assertions[r.index];
        return {
            passed: r.passed,
            status: t(r.passed ? 'checkpassed' : 'checkfailed'),
            label: typeof a.label === 'string' && a.label !== '' ? a.label : describe(a, t),
        };
    });
    const passed = items.filter((i) => i.passed).length;
    return {items, passed, total: items.length, done: items.length > 0 && passed === items.length};
};
