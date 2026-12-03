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
 * The engine against the recorded results of real bash, coreutils and git (tests/differential/expected.json,
 * recorded in WSL by devtools/shelllab-diff.mjs).
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {CASES} from '../differential/cases.mjs';
import {runCase, normalise, compareResults} from '../differential/harness.mjs';

const expected = JSON.parse(fs.readFileSync(new URL('../differential/expected.json', import.meta.url), 'utf8'));

for (const c of CASES) {
    test(`same as bash: ${c.name}`, {skip: c.known ? `known difference: ${c.known}` : false}, () => {
        assert.ok(expected[c.name], 'recorded in WSL');
        const diffs = compareResults(normalise(expected[c.name]), normalise(runCase(c)));
        assert.deepEqual(diffs, []);
    });
}
