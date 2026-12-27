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
 * Tests of the scenario loader, the snapshot and the grader.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildShell, normalise, parseConfig} from '../../amd/src/config-lazy.js';
import {buildSnapshot, serialiseSnapshot} from '../../amd/src/snapshot-lazy.js';
import {grade, commandNames} from '../../amd/src/grader-lazy.js';
import {FIXTURES} from '../fixtures/grading-scenarios.mjs';

const EXPECTED = {
    'logs-correct': 1, 'logs-wrong-mode': 0.7, 'logs-wrong-content': 0.5, 'logs-nothing': 0,
    'git-merged': 1, 'git-not-merged': 0.4, 'git-merged-dirty': 0.8, 'git-merged-on-feature': 0.5,
    'conflict-resolved': 1, 'conflict-unresolved': 0, 'conflict-markers-committed': 0.75,
    'remote-synced-and-tagged': 1, 'remote-not-pushed': 0.5,
    'ignore-correct': 1, 'ignore-missing-rule': 0.5, 'ignore-negated': 0.5, 'ignore-nested-and-anchored': 1,
    'ignore-exclude-and-global': 1, 'ignore-env-forced': 0.75, 'ignore-tracked-changed': 0.5,
    'untrack-correct': 0.75, 'untrack-not-ignored': 0.5, 'untrack-deleted': 0.5,
    'quota-correct': 0.667, 'quota-wrong-limit': 0.167, 'quota-group-and-removed': 0,
    'services-correct': 0.556, 'services-untouched': 0.444, 'services-started-not-enabled': 0.222,
    'disks-correct': 0.6, 'disks-wrong-size-not-mounted': 0.2, 'disks-vfat-elsewhere': 0.4, 'disks-untouched': 0,
    'swap-correct': 1, 'swap-not-active': 0.333, 'logical-correct': 1, 'logical-primaries-only': 0.25, 'gpt-correct': 1,
    'gpt-wrong-table': 0,
    'packages-correct': 0.75, 'packages-no-update': 0, 'packages-untouched': 0,
    'cron-running': 1, 'cron-stopped': 0.333,
    'acl-correct': 1, 'acl-no-default': 0.6, 'acl-wrong-mask': 0.8, 'acl-removed': 0.4,
    'sudo-untouched': 0.571, 'sudo-restart-only': 0.571, 'sudo-aliases-and-negation': 0.714,
    'sudo-group-runas-arguments': 0.857, 'sudo-continuation-and-error': 0.714, 'sudo-world-writable-file': 0.429,
    'sudo-removed': 0.429,
    'gh-flow-done': 0.538,
    'gh-reviewed-by-ana': 0.615,
    'gh-flow-untouched': 0.308,
    'gh-protected-push': 0.308,
};

for (const f of FIXTURES) {
    test(`grading: ${f.name}`, () => {
        const cfg = normalise(f.scenario);
        const sh = buildShell(cfg);
        f.commands.forEach((line) => sh.run(line));
        const snap = buildSnapshot(sh);
        assert.equal(snap.clock, snap.startClock + 60 * snap.history.length);
        assert.ok(serialiseSnapshot(snap) !== null);
        assert.equal(Math.round(grade(snap, cfg.assertions).fraction * 1000) / 1000, EXPECTED[f.name]);
    });
}

test('a scenario builds the same Git history every time', () => {
    const cfg = normalise(FIXTURES.find((f) => f.name === 'git-merged').scenario);
    const a = buildSnapshot(buildShell(cfg));
    const b = buildSnapshot(buildShell(cfg));
    assert.deepEqual(a.repos[0].refs, b.repos[0].refs);
    assert.equal(a.history.length, 0);
    assert.equal(a.cwd, '/home/student/projekat');
});

test('files of a scenario get owner and mode', () => {
    const sh = buildShell(normalise({files: {'/srv/data/x.txt': {content: 'x', mode: '0600', owner: 'admin'}}}));
    const snap = buildSnapshot(sh);
    assert.equal(snap.files['/srv/data/x.txt'].mode, '0600');
    assert.equal(snap.files['/srv/data/x.txt'].owner, 'admin');
    assert.equal(sh.run('cat /srv/data/x.txt').code, 1);
});

test('scenario parsing', () => {
    assert.equal(parseConfig('{"schema":"weblab-v1"}'), null);
    assert.equal(parseConfig('nope'), null);
    const cfg = parseConfig('{"schema":"shelllab-v1","mode":"git","user":"Bad User","limits":{"steps":-1}}');
    assert.equal(cfg.user, 'student');
    assert.equal(cfg.ui.showGitGraph, true);
    assert.equal(cfg.limits.steps, 100000);
});

test('command names of a line', () => {
    assert.deepEqual(commandNames('grep 404 log | sort | uniq -c > x && LC_ALL=C ls; cd ..'), ['grep', 'sort', 'uniq', 'ls', 'cd']);
});

test('snapshot carries ACLs and file_acl checks base, short and invalid entries', () => {
    const sh = buildShell(normalise({files: {'/home/student/f.txt': {content: 'x', mode: '0640'}}}));
    sh.run('ln -s f.txt /home/student/l.txt');
    const baseSnap = buildSnapshot(sh);
    assert.equal(baseSnap.files['/home/student/f.txt'].acl, undefined);
    assert.equal(grade(baseSnap, [{type: 'file_acl', path: '/home/student/f.txt', expected: 'user::rw-,o::-'}]).fraction, 1);
    assert.equal(grade(baseSnap, [{type: 'file_acl', path: '/home/student/f.txt', expected: 'u:nobody:r'}]).fraction, 0);
    assert.equal(grade(baseSnap, [{type: 'file_acl', path: '/home/student/l.txt', expected: 'user::rwx'}]).fraction, 0);
    sh.run('mkdir /home/student/d && setfacl -m u:nobody:rx -d -m u:nobody:7 /home/student/d');
    const aclSnap = buildSnapshot(sh);
    assert.match(aclSnap.files['/home/student/d'].acl, /user:nobody:r-x/);
    assert.match(aclSnap.files['/home/student/d'].defaultAcl, /user:nobody:rwx/);
    assert.equal(grade(aclSnap, [
        {type: 'file_acl', path: '/home/student/d', expected: 'u:nobody:5,d:u:nobody:rwx'},
        {type: 'file_acl', path: '/home/student/d', expected: 'm::5'},
    ]).fraction, 1);
    for (const bad of ['', 'u:nobody', 'x:nobody:r', 'mask:nobody:r', 'u:nobody:rr', 'u:nobody:9']) {
        assert.equal(grade(aclSnap, [{type: 'file_acl', path: '/home/student/d', expected: bad}]).fraction, 0, bad);
    }
});
