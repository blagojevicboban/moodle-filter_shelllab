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
 * Writes the grading fixtures of qtype_shelllab: real engine snapshots of grading-scenarios.mjs and the results of the
 * JS grader, which the PHP verifier must reproduce.
 *
 * Usage: node --import ./tests/register.mjs tests/fixtures/write-grading-json.mjs \
 *     ../moodle-qtype_shelllab/tests/fixtures/grading.json
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import fs from 'node:fs';
import {buildShell, normalise} from '../../amd/src/config-lazy.js';
import {buildSnapshot} from '../../amd/src/snapshot-lazy.js';
import {grade} from '../../amd/src/grader-lazy.js';
import {FIXTURES} from './grading-scenarios.mjs';

const checkMode = process.argv.includes('--check');
const out = process.argv.slice(2).find((a) => a !== '--check');
if (!out) {
    process.stderr.write('Usage: write-grading-json.mjs [--check] <path of grading.json>\n');
    process.exit(2);
}
const data = FIXTURES.map((f) => {
    const cfg = normalise(f.scenario);
    const sh = buildShell(cfg);
    f.commands.forEach((line) => sh.run(line));
    const snapshot = buildSnapshot(sh);
    const result = grade(snapshot, cfg.assertions);
    return {
        name: f.name,
        clock: cfg.clock,
        assertions: cfg.assertions,
        snapshot,
        expected: {fraction: Math.round(result.fraction * 1e6) / 1e6, passed: result.results.map((r) => r.passed)},
    };
});
const rendered = JSON.stringify(data, null, 1) + '\n';
if (checkMode) {
    const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8').replace(/\r\n/g, '\n') : '';
    if (current !== rendered) {
        process.stderr.write(`Stale grading fixture: ${out} differs from filter_shelllab engine output.\n`);
        process.exit(1);
    }
    process.stdout.write(`${data.length} fixtures fresh in ${out}\n`);
} else {
    fs.writeFileSync(out, rendered);
    process.stdout.write(`${data.length} fixtures written to ${out}\n`);
}
