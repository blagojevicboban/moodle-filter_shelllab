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
 * Tests of free, lscpu, ip and ping over the made-up machine.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildShell} from '../../amd/src/config-lazy.js';

const sh = buildShell({schema: 'shelllab-v1'});

test('free and lscpu', () => {
    assert.match(sh.run('free').out, /^Mem: +4026532 +612340 /m);
    assert.match(sh.run('free -h').out, /^Mem: +3\.8Gi +598Mi /m);
    assert.match(sh.run('free -h').out, /^Swap: +2\.0Gi +0B /m);
    assert.match(sh.run('lscpu').out, /^CPU\(s\): +4$/m);
});

test('ip shows addresses and routes', () => {
    assert.match(sh.run('ip a').out, /inet 192\.168\.1\.10\/24 brd 192\.168\.1\.255 scope global enp0s3/);
    assert.match(sh.run('ip -br address show dev enp0s3').out, /^enp0s3 +UP +192\.168\.1\.10\/24/);
    assert.match(sh.run('ip r').out, /^default via 192\.168\.1\.1 dev enp0s3/);
    assert.equal(sh.run('ip link show eth9').err, 'Device "eth9" does not exist.\n');
});

test('ping: only the machine and the gateway answer', () => {
    const ok = sh.run('ping -c 2 localhost');
    assert.equal(ok.code, 0);
    assert.match(ok.out, /2 packets transmitted, 2 received, 0% packet loss/);
    assert.equal(sh.run('ping -c1 192.168.1.1').code, 0);
    assert.equal(sh.run('ping -c 1 192.168.1.77').code, 1);
    assert.equal(sh.run('ping -c 1 8.8.8.8').err, 'ping: connect: Network is unreachable\n');
    assert.equal(sh.run('ping example.org').code, 2);
});

test('who, w and last show the login of the student', () => {
    // The first two lines of each as who and last (util-linux 2.39) print them from a login file with these records.
    assert.equal(sh.run('who').out, 'student  pts/0        2026-01-01 00:00\n');
    assert.equal(sh.run('who am i').out, sh.run('who').out);
    assert.equal(sh.run('who -H').out.split('\n')[0], 'NAME     LINE         TIME             COMMENT');
    assert.equal(sh.run('who -b').out, '         system boot  2026-01-01 00:00\n');
    assert.equal(sh.run('who -q').out, 'student\n# users=1\n');
    assert.equal(sh.run('who -z').code, 1);
    assert.equal(sh.run('last').out,
        'student  pts/0                         Thu Jan  1 00:00   still logged in\n' +
        'reboot   system boot  6.8.0-shelllab   Thu Jan  1 00:00   still running\n' +
        '\nwtmp begins Thu Jan  1 00:00:00 2026\n');
    assert.match(sh.run('last -n 1').out, /^student [^\n]*\n\nwtmp begins/);
    assert.match(sh.run('last -1 reboot').out, /^reboot [^\n]*\n\nwtmp begins/);
    assert.equal(sh.run('last ana').out, '\nwtmp begins Thu Jan  1 00:00:00 2026\n');
    const w = sh.run('w').out.split('\n');
    assert.match(w[0], /^ \d\d:\d\d:00 up \d+ min, {2}1 user,/);
    assert.equal(w[2].indexOf('00:00'), w[1].indexOf('LOGIN@'));
    assert.match(sh.run('w -h student').out, /^student {2}pts\/0 /);
    assert.equal(sh.run('w -h ana').out, '');
});
