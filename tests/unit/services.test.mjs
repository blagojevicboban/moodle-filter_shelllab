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
 * The simulated services: systemctl, journalctl, nginx -t, the snapshot and the service_state check.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildShell, normalise} from '../../amd/src/config-lazy.js';
import {buildSnapshot} from '../../amd/src/snapshot-lazy.js';
import {grade} from '../../amd/src/grader-lazy.js';
import {checkNginxConfig} from '../../amd/src/engine/services-lazy.js';

const shell = (scenario = {}) => buildShell(normalise(scenario));

test('a fresh machine runs only cron and writes no log file', () => {
    const sh = shell();
    assert.equal(sh.run('systemctl is-active cron').out, 'active\n');
    const ssh = sh.run('systemctl is-active ssh');
    assert.deepEqual([ssh.out, ssh.code], ['inactive\n', 3]);
    const enabled = sh.run('systemctl is-enabled ssh.service');
    assert.deepEqual([enabled.out, enabled.code], ['disabled\n', 1]);
    const unknown = sh.run('systemctl is-enabled nosuch');
    assert.deepEqual([unknown.out, unknown.code], ['not-found\n', 4]);
    assert.notEqual(sh.run('test -e /var/log/syslog').code, 0);
});

test('changing a service needs root', () => {
    const sh = shell();
    const start = sh.run('systemctl start ssh');
    assert.equal(start.code, 1);
    assert.match(start.err, /^Failed to start ssh\.service: Interactive authentication required\./);
    assert.equal(sh.run('systemctl enable ssh').code, 1);
    const journal = sh.run('journalctl -u ssh');
    assert.equal(journal.code, 1);
    assert.match(journal.err, /insufficient permissions/);
});

test('start, enable, stop and status of a unit', () => {
    const sh = shell();
    const on = sh.run('sudo systemctl enable --now ssh');
    assert.equal(on.code, 0);
    assert.match(on.err, /^Created symlink .*multi-user\.target\.wants\/ssh\.service → /);
    const status = sh.run('systemctl status ssh');
    assert.equal(status.code, 0);
    assert.match(status.out, /^● ssh\.service - OpenBSD Secure Shell server\n/);
    assert.match(status.out, /; enabled; preset: enabled\)\n {5}Active: active \(running\) since /);
    assert.equal(sh.run('sudo systemctl stop ssh').code, 0);
    assert.equal(sh.run('systemctl status ssh').code, 3);
    assert.match(sh.run('sudo journalctl -u ssh -n 1').out, / lab01 systemd\[1\]: Stopped ssh\.service - /);
    assert.match(sh.run('sudo grep -c ssh /var/log/syslog').out, /^[1-9]/);
    assert.equal(sh.run('cat /var/log/syslog').code, 1);
});

test('unknown units', () => {
    const sh = shell();
    const status = sh.run('systemctl status nosuch');
    assert.deepEqual([status.err, status.code], ['Unit nosuch.service could not be found.\n', 4]);
    assert.equal(sh.run('sudo systemctl start nosuch').code, 5);
    assert.equal(sh.run('sudo systemctl enable nosuch').err, 'Failed to enable unit, unit nosuch.service does not exist.\n');
    assert.equal(sh.run('sudo journalctl -u nosuch').out, '-- No entries --\n');
});

test('nginx with a broken configuration fails until it is corrected', () => {
    const sh = shell({preset: 'service-manage'});
    assert.equal(sh.run('systemctl is-failed nginx').out, 'failed\n');
    assert.match(sh.run('sudo journalctl -u nginx -p err').out,
        /\[emerg\] .*directive "listen" is not terminated by ";" in \/etc\/nginx\/nginx\.conf:6\n/);
    assert.match(sh.run('sudo nginx -t').err, /test failed/);
    const start = sh.run('sudo systemctl restart nginx');
    assert.equal(start.code, 1);
    assert.match(start.err, /^Job for nginx\.service failed/);
    assert.match(sh.run('systemctl list-units --type=service').out, /● nginx\.service +loaded failed +failed/);
    sh.run("sudo sed -i 's/listen 80$/listen 80;/' /etc/nginx/nginx.conf");
    assert.equal(sh.run('sudo nginx -t').code, 0);
    assert.equal(sh.run('sudo systemctl start nginx').code, 0);
    sh.run('echo "}" | sudo tee -a /etc/nginx/nginx.conf');
    assert.equal(sh.run('sudo systemctl reload nginx').code, 1);
    assert.equal(sh.run('systemctl is-active nginx').out, 'active\n');
});

test('the nginx syntax check', () => {
    assert.equal(checkNginxConfig('events {}\nhttp {\n    log_format a "$x"\n        "$y"; # note ;\n}\n'), null);
    assert.equal(checkNginxConfig('http {\n').message, 'unexpected end of file, expecting ";" or "}"');
    assert.equal(checkNginxConfig('}\n').message, 'unexpected "}"');
    assert.equal(checkNginxConfig(';\n').message, 'unexpected ";"');
    assert.equal(checkNginxConfig('a "b\n;').message, 'unexpected end of file, expecting ";" or "}"');
});

test('the snapshot lists the units and service_state checks them', () => {
    const sh = shell({services: {ssh: {active: true}}});
    assert.deepEqual(buildSnapshot(sh).services, [
        {name: 'cron', active: 'active', enabled: true},
        {name: 'nginx', active: 'inactive', enabled: false},
        {name: 'ssh', active: 'active', enabled: false},
    ]);
    const check = (service, expected) => grade(buildSnapshot(sh), [{type: 'service_state', service, expected}]).fraction;
    assert.equal(check('ssh', 'active'), 1);
    assert.equal(check('ssh.service', 'disabled active'), 1);
    assert.equal(check('ssh', 'active enabled'), 0);
    assert.equal(check('cron', 'active enabled'), 1);
    assert.equal(check('nosuch', 'inactive'), 0);
    assert.equal(check('ssh', ''), 0);
    assert.equal(check('ssh', 'running'), 0);
});
