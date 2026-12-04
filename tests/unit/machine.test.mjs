/**
 * Tests of free, lscpu, ip and ping over the made-up machine.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildShell} from '../../amd/src/config.js';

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
