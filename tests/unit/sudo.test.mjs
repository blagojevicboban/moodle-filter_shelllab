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
 * Tests of sudo, sudo -l, visudo and the sudoers rules. The decisions and the list lines of RECORDED were taken from
 * sudo 1.9.15 (sudo -l -U bob -u RUNAS COMMAND) with the same rules.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildShell} from '../../amd/src/config-lazy.js';
import {parseSudoers, decide, rulesFor, listLines, errorText} from '../../amd/src/engine/sudoers-lazy.js';

const RECORDED = JSON.parse(fs.readFileSync('tests/fixtures/sudoers.json', 'utf8'));

test('sudoers: the same decisions and list lines as sudo', () => {
    const who = {user: 'bob', groups: ['bob'], host: 'lab01'};
    for (const {rules, allowed, list} of RECORDED.cases) {
        const policy = parseSudoers(rules);
        assert.deepEqual(policy.errors, [], rules);
        const got = RECORDED.requests.map(([runas, path, ...args]) =>
            (decide(policy, who, {runas, path, args, builtin: false}).allowed ? 1 : 0)).join('');
        assert.equal(got, allowed, rules);
        assert.equal(listLines(policy, rulesFor(policy, who)).map((l) => `    ${l}\n`).join(''), list, rules);
    }
});

test('sudoers: errors point at the wrong word, as visudo does', () => {
    const {errors, rules} = parseSudoers('ana ALL=(root NOPASSWD ALL\nana ALL=(ALL) id\n', '/tmp/x');
    assert.equal(rules.length, 0);
    assert.equal(errorText(errors[0]), '/tmp/x:1:15: syntax error\nana ALL=(root NOPASSWD ALL\n              ^~~~~~~~\n');
    assert.equal(errorText(errors[1]), '/tmp/x:2:15: expected a fully-qualified path name\nana ALL=(ALL) id\n              ^~\n');
});

const lab = (rules) => buildShell({schema: 'shelllab-v1', files: {
    '/home/ana': {type: 'dir', owner: 'ana'},
    '/etc/sudoers.d/ana': {content: rules, owner: 'root', mode: '0440'},
}}, {tty: true, interactive: true});

test('sudo: the student may do everything, others only what the rules say', () => {
    const sh = lab('ana ALL=(root) NOPASSWD: /usr/bin/id\n');
    assert.equal(sh.run('sudo whoami').out, 'root\n');
    assert.match(sh.run('sudo -u ana sudo id').out, /^uid=0\(root\)/);
    assert.match(sh.run('sudo -u ana sudo /usr/bin/id').out, /^uid=0\(root\)/);
    assert.equal(sh.run('sudo -u ana sudo cat /etc/shadow').err,
        'Sorry, user ana is not allowed to execute \'/usr/bin/cat /etc/shadow\' as root on lab01.\n');
    assert.equal(sh.run('sudo useradd bob && sudo -u bob sudo id').err, 'bob is not in the sudoers file.\n');
    assert.equal(sh.run('sudo -l -U bob').out, 'User bob is not allowed to run sudo on lab01.\n');
    assert.equal(sh.run('cat /etc/sudoers').code, 1);
});

test('sudo -l lists the rules of a user', () => {
    const sh = lab('ana ALL=(root) NOPASSWD: /usr/bin/id\n');
    const text = 'Matching Defaults entries for ana on lab01:\n    env_reset\n\n' +
        'User ana may run the following commands on lab01:\n    (root) NOPASSWD: /usr/bin/id\n';
    assert.equal(sh.run('sudo -l -U ana').out, text);
    assert.equal(sh.run('sudo -u ana sudo -l').out, text);
    assert.equal(sh.run('sudo -u ana sudo -l id').out, '/usr/bin/id\n');
    assert.equal(sh.run('sudo -u ana sudo -l ls').code, 1);
});

test('visudo checks the files and does not save a syntax error', () => {
    const sh = lab('ana ALL=(root) /usr/bin/id\n');
    assert.equal(sh.run('visudo -c').err, 'visudo: /etc/sudoers: Permission denied\n');
    assert.equal(sh.run('sudo visudo -c').out,
        '/etc/sudoers: parsed OK\n/etc/sudoers.d/90-lab: parsed OK\n/etc/sudoers.d/ana: parsed OK\n');
    assert.equal(sh.run('sudo visudo -f /etc/sudoers.d/web').edit.path, '/etc/sudoers.d/web');
    assert.match(sh.saveEdit('/etc/sudoers.d/web', 'x y\n', 0), /web:1:4: syntax error/);
    assert.equal(sh.saveEdit('/etc/sudoers.d/web', 'ana ALL=(root) /usr/bin/ls\n', 0), null);
    assert.equal(sh.run('sudo stat -c %a /etc/sudoers.d/web').out, '440\n');
    sh.run('sudo chmod 644 /etc/sudoers.d/web');
    assert.equal(sh.run('sudo visudo -c').err, '/etc/sudoers.d/web: bad permissions, should be mode 0440\n');
});
