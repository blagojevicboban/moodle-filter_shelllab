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
 * Ignore patterns of git: wildmatch, the parsing of .gitignore lines and the quoting of paths.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {wildRegex, parseIgnore, quotePath} from '../../amd/src/engine/git_ignore-lazy.js';

test('wildmatch: stars, double stars, classes and escapes', () => {
    const yes = (p, s) => assert.ok(wildRegex(p).test(s), `${p} should match ${s}`);
    const no = (p, s) => assert.ok(!wildRegex(p).test(s), `${p} should not match ${s}`);
    yes('*.log', 'a.log');
    no('*.log', 'd/a.log');
    yes('**/tmp', 'tmp');
    yes('**/tmp', 'a/b/tmp');
    yes('a/**/b', 'a/b');
    yes('a/**/b', 'a/x/y/b');
    no('a/**/b', 'ab');
    yes('a/**', 'a/x/y');
    no('a/**', 'a');
    yes('a**b', 'axxb');
    no('a**b', 'a/b');
    yes('f.ba[kc]', 'f.bac');
    no('f.ba[!kc]', 'f.bak');
    no('x[!a]y', 'x/y');
    yes('[[:digit:]]*', '7days');
    yes('\\#hash', '#hash');
    yes('a\\*', 'a*');
    no('a\\*', 'ab');
    yes('[]]', ']');
    yes('a[', 'a[');
});

test('parse: comments, negation, directory rules, anchors and trailing spaces', () => {
    const rules = parseIgnore('# c\n\n!keep.log\nbuild/\n/root.txt\ndoc/*.md\nsp\\ \ntrail  \r\n', 'sub', 'sub/.gitignore');
    assert.deepEqual(rules.map((r) => [r.raw, r.negate, r.dirOnly, r.anchored, r.line]), [
        ['!keep.log', true, false, false, 3],
        ['build/', false, true, false, 4],
        ['/root.txt', false, false, true, 5],
        ['doc/*.md', false, false, true, 6],
        ['sp\\ ', false, false, false, 7],
        ['trail', false, false, false, 8],
    ]);
    assert.ok(rules[4].re.test('sp '));
    assert.equal(rules[0].source, 'sub/.gitignore');
    assert.equal(rules[0].base, 'sub');
});

test('quotePath: spaces, quotes and bytes above 0x7f', () => {
    assert.equal(quotePath('plain/file.txt'), 'plain/file.txt');
    assert.equal(quotePath('sp ace'), '"sp ace"');
    assert.equal(quotePath('a"b'), '"a\\"b"');
    assert.equal(quotePath('tab\there'), '"tab\\there"');
    assert.equal(quotePath('š'), '"\\305\\241"');
});
