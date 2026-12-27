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
 * Tests of the simulated packages: apt, apt-get, dpkg and the commands that come and go with them.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildShell} from '../../amd/src/config-lazy.js';

const shell = (packages) => buildShell({schema: 'shelllab-v1', packages}, {interactive: true});

test('removing a package takes its commands away and installing gives them back', () => {
    const sh = shell();
    assert.equal(sh.run('which tree').out, '/usr/bin/tree\n');
    assert.match(sh.run('sudo apt remove -y tree').out, /Removing tree \(2\.1\.1-2ubuntu3\)/);
    const missing = sh.run('tree');
    assert.equal(missing.code, 127);
    assert.equal(missing.err, 'Command \'tree\' not found, but can be installed with:\nsudo apt install tree\n');
    assert.equal(sh.run('which tree').code, 1);
    assert.equal(sh.run('sudo apt-get install tree').code, 0);
    assert.equal(sh.run('tree').code, 0);
});

test('dependencies ask before they are installed and are left for autoremove', () => {
    const sh = shell();
    assert.equal(sh.run('cowsay hi').code, 127);
    const asked = sh.run('sudo apt install cowsay');
    assert.match(asked.out, /additional packages will be installed:\n {2}libtext-charwidth-perl\n/);
    assert.equal(sh.session.prompt, 'Do you want to continue? [Y/n] ');
    assert.match(sh.run('').out, /Setting up cowsay/);
    assert.equal(sh.session, null);
    assert.equal(sh.run('which cowsay').out, '/usr/games/cowsay\n');
    assert.equal(sh.run('cowsay Moo').out.split('\n')[1], '< Moo >');
    assert.match(sh.run('sudo apt remove -y cowsay').out, /no longer required:\n {2}libtext-charwidth-perl\n/);
    assert.match(sh.run('sudo apt autoremove -y').out, /Removing libtext-charwidth-perl/);
    assert.match(sh.run('dpkg -l libtext-charwidth-perl').err, /no packages found/);
});

test('answers: no aborts, a pipe answers, the end of the input aborts', () => {
    const sh = shell();
    sh.run('sudo apt remove rsync');
    const no = sh.run('n');
    assert.deepEqual([no.out, no.code], ['Abort.\n', 1]);
    assert.equal(sh.run('which rsync').code, 0);
    assert.equal(sh.run('sudo apt remove rsync < /dev/null').code, 1);
    assert.equal(sh.run('which rsync').code, 0);
    assert.equal(sh.run('echo y | sudo apt remove rsync').code, 0);
    assert.equal(sh.run('which rsync').code, 1);
});

test('root, empty package lists and unknown packages', () => {
    const sh = shell({removed: ['tree'], updated: false});
    assert.equal(sh.run('apt install tree').code, 100);
    assert.match(sh.run('apt update').err, /\/var\/lib\/apt\/lists\/lock/);
    assert.match(sh.run('sudo apt install tree').err, /E: Unable to locate package tree/);
    assert.doesNotMatch(sh.run('apt list').out, /^tree\//m);
    assert.equal(sh.run('sudo apt update').code, 0);
    assert.match(sh.run('apt list tree').out, /^tree\/noble 2\.1\.1-2ubuntu3 amd64$/m);
    assert.match(sh.run('apt search cow').out, /configurable talking cow/);
    assert.equal(sh.run('sudo apt install nosuch').code, 100);
    assert.match(sh.run('apt-get list').err, /E: Invalid operation list/);
});

test('dpkg lists packages, their files and owners', () => {
    const sh = shell();
    assert.match(sh.run('dpkg -l bc').out, /^ii {2}bc +1\.07\.1-3ubuntu4 +amd64 +GNU bc/m);
    assert.match(sh.run('dpkg -L acl').out, /^\/usr\/bin\/setfacl$/m);
    assert.equal(sh.run('dpkg -S /usr/bin/rsync').out, 'rsync: /usr/bin/rsync\n');
    assert.match(sh.run('dpkg -s tree').out, /^Status: install ok installed$/m);
    assert.equal(sh.run('dpkg -s cowsay').code, 1);
});

test('installed packages have their files; removing takes them away', () => {
    const sh = buildShell({schema: 'shelllab-v1'});
    assert.equal(sh.run('ls /usr/bin/bc /usr/sbin/nginx /usr/share/doc/bc/copyright').code, 0);
    assert.equal(sh.run('echo "2*21" | /usr/bin/bc').out, '42\n');
    assert.equal(sh.run('ls /usr/bin/hello').code, 2);
    sh.run('sudo apt install hello');
    assert.equal(sh.run('/usr/bin/hello').out, 'Hello, world!\n');
    sh.run('cp /usr/bin/hello ~/greet');
    assert.equal(sh.run('./greet').out, 'Hello, world!\n');
    sh.run('sudo apt remove -y hello');
    assert.equal(sh.run('ls /usr/bin/hello /usr/share/doc/hello').code, 2);
    assert.equal(sh.run('./greet').code, 127);
    // A file that replaced a program is an ordinary script.
    sh.run('echo "echo mine" | sudo tee /usr/bin/bc');
    assert.equal(sh.run('/usr/bin/bc').out, 'mine\n');
});

test('the nginx service belongs to the nginx package', () => {
    const sh = buildShell({schema: 'shelllab-v1'});
    sh.run('sudo systemctl start nginx');
    assert.equal(sh.run('sudo apt remove -y nginx').code, 0);
    assert.equal(sh.run('systemctl status nginx').err, 'Unit nginx.service could not be found.\n');
    assert.doesNotMatch(sh.run('systemctl status').out, /nginx/);
    assert.equal(sh.run('sudo systemctl start nginx').code, 5);
    assert.equal(sh.run('nginx -t').code, 127);
    assert.equal(sh.run('sudo apt install nginx').code, 0);
    assert.equal(sh.run('systemctl is-active nginx').out, 'active\n');
    assert.equal(sh.run('systemctl is-enabled nginx').out, 'enabled\n');
});
