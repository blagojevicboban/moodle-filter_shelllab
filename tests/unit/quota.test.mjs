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
 * Disk quotas where there is no real tool to compare with: other users, the snapshot, the checks and sudo.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildShell, normalise} from '../../amd/src/config-lazy.js';
import {buildSnapshot} from '../../amd/src/snapshot-lazy.js';
import {grade} from '../../amd/src/grader-lazy.js';

const shell = () => buildShell(normalise({files: {'/home/ana': {type: 'dir', owner: 'ana', mode: '0750'}}}));

test('another user is stopped at the hard limit, root is not', () => {
    const sh = shell();
    sh.run('sudo setquota -u ana 0 8 0 0 -a');
    sh.run('seq 1 2000 > /tmp/big; chmod 644 /tmp/big');
    const refused = sh.run('sudo -u ana cp /tmp/big /home/ana/f');
    assert.match(refused.err, /cp: error copying '\/tmp\/big' to '\/home\/ana\/f': Disk quota exceeded/);
    assert.equal(sh.run('sudo wc -c /home/ana/f').out, '4096 /home/ana/f\n');
    assert.equal(sh.run('sudo cp /home/ana/f /home/ana/g').code, 0);
    assert.match(sh.run('sudo repquota -a').out, /^ana +-- +8 +0 +8 /m);
});

test('the grace period of a soft limit ends after sleep', () => {
    const sh = shell();
    sh.run('sudo setquota -t 100 100 -a');
    sh.run('sudo setquota -u student 0 0 2 10 -a');
    assert.equal(sh.run('touch a b').code, 0);
    const clock = sh.clock;
    const late = sh.run('sleep 5m; touch c');
    assert.match(late.err, /cannot touch 'c': Disk quota exceeded/);
    assert.equal(sh.clock, clock + 60);
});

test('the snapshot lists the limits and quota_limits checks them', () => {
    const sh = shell();
    assert.equal(buildSnapshot(sh).quotas, undefined);
    sh.run('sudo setquota -u ana 1G 2G 1k 2k -a');
    const snap = buildSnapshot(sh);
    assert.deepEqual(snap.quotas, [{type: 'user', name: 'ana', bsoft: 1048576, bhard: 2097152, isoft: 1000, ihard: 2000}]);
    const check = (expected, who = {user: 'ana'}) => grade(snap, [Object.assign({type: 'quota_limits', expected}, who)]).fraction;
    assert.equal(check('1G 2048M 1000 2k'), 1);
    assert.equal(check('1G 2G 1k 3k'), 0);
    assert.equal(check('1G 2G 1k 2k', {}), 0);
    assert.equal(check('0 0 0 0', {group: 'ana'}), 1);
});

test('quota commands: usage errors', () => {
    const sh = shell();
    assert.equal(sh.run('quota -z').code, 1);
    assert.match(sh.run('sudo repquota').err, /Bad number of arguments/);
    assert.match(sh.run('sudo setquota -u ana 1 2 3 4 /home').err, /not found or has no quota enabled/);
    assert.equal(sh.run('sudo setquota -u ana 1 2 3 4 /').code, 0);
    assert.equal(sh.run('sudo setquota -u ana 1 2 3 4 /dev/sda1').code, 0);
});
