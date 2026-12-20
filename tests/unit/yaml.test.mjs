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
 * Tests of the YAML subset parser against PyYAML (expected.json is recorded with record.py in WSL) and its error lines.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseYaml, yamlProblem, yamlGet} from '../../amd/src/engine/yaml-lazy.js';

const dir = new URL('../differential/yaml/', import.meta.url);
const cases = JSON.parse(readFileSync(new URL('cases.json', dir), 'utf8'));
const expected = JSON.parse(readFileSync(new URL('expected.json', dir), 'utf8'));

for (const [name, source] of Object.entries(cases)) {
    test(`same as PyYAML: ${name}`, () => {
        assert.deepEqual(parseYaml(source), expected[name].value);
    });
}

test('escapes in double quotes', () => {
    assert.deepEqual(parseYaml('a: "t\\tx\\ny"\nb: "\\u0041\\x42"\n'), {a: 't\tx\ny', b: 'AB'});
});

test('on stays a string key (GitHub style)', () => {
    assert.deepEqual(parseYaml('on:\n  push:\n    branches: [main]\n'), {on: {push: {branches: ['main']}}});
});

test('errors name the line', () => {
    assert.match(yamlProblem('a: 1\n\tb: 2\n'), /^line 2: .*tab/);
    assert.match(yamlProblem('a: 1\na: 2\n'), /^line 2: duplicate key "a"/);
    assert.match(yamlProblem('a:\n  b: 1\n c: 2\n'), /^line 3:/);
    assert.match(yamlProblem('a: [1, 2\n'), /^line 1: unterminated flow/);
    assert.match(yamlProblem('a: "open\n'), /^line 1: unterminated/);
    assert.match(yamlProblem('a: 1\nplain text\n'), /^line 2:/);
    assert.match(yamlProblem('a: &x 1\n'), /^line 1: anchors/);
    assert.equal(yamlProblem('a: 1\nb: [x]\n'), '');
});

test('yamlGet walks a dotted path', () => {
    const data = parseYaml('jobs:\n  t:\n    steps:\n      - run: x\n');
    assert.equal(yamlGet(data, 'jobs.t.steps.0.run'), 'x');
    assert.equal(yamlGet(data, 'jobs.u'), undefined);
});
