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
 * Unit tests of ACLs that the differential test cannot cover: access checks as other users (they need root), setfacl
 * as root, the terminal layout of getfacl and the ACL text in dumps.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {Shell} from '../../amd/src/engine/shell-lazy.js';

const shell = (options = {}) => new Shell(Object.assign({t: (key) => key}, options));

/**
 * A shell with users ana (group dev), bob and eve, and a project folder of student.
 *
 * @returns {Shell}
 */
const team = () => {
    const sh = shell();
    for (const line of ['sudo groupadd dev', 'sudo useradd -m -G dev ana', 'sudo useradd -m bob', 'sudo useradd -m eve',
        'chmod 755 ~', 'mkdir p; echo secret > p/f; chmod 700 p; chmod 600 p/f']) {
        assert.equal(sh.run(line).code, 0, line);
    }
    return sh;
};

test('acl: named users and groups get access, the mask limits it, others are left out', () => {
    const sh = team();
    assert.equal(sh.run('sudo -u ana cat p/f').code, 1);
    sh.run('setfacl -m u:ana:rx,g:dev:x p; setfacl -m u:ana:r p/f');
    assert.equal(sh.run('sudo -u ana cat p/f').out, 'secret\n');
    assert.equal(sh.run('sudo -u ana ls p').out, 'f\n');
    assert.equal(sh.run('sudo -u eve cat p/f').err, 'cat: p/f: Permission denied\n');
    // The mask (group class bits) limits the named entries.
    sh.run('chmod g-r p/f');
    assert.equal(sh.run('sudo -u ana cat p/f').code, 1);
    sh.run('setfacl -m m::r p/f');
    assert.equal(sh.run('sudo -u ana cat p/f').code, 0);
    // A named user entry wins over the groups and the other entry.
    sh.run('setfacl -m u:bob:-,o::r p/f; setfacl -m u:bob:x,o::x p');
    assert.equal(sh.run('sudo -u bob cat p/f').code, 1);
    assert.equal(sh.run('sudo -u eve cat p/f').out, 'secret\n');
    // A matching group entry without the bit denies, even when other has it.
    sh.run('setfacl -x u:ana p/f; setfacl -m g:dev:-,o::rw p/f');
    assert.equal(sh.run('sudo -u ana cat p/f').code, 1);
    sh.run('setfacl -m g:dev:rw p/f');
    assert.equal(sh.run('echo more | sudo -u ana tee -a p/f').code, 0);
    assert.equal(sh.run('cat p/f').out, 'secret\nmore\n');
});

test('acl: only the owner or root changes an ACL, and the default ACL reaches new files of other users', () => {
    const sh = team();
    sh.run('setfacl -m u:ana:rwx p; setfacl -d -m u:ana:rwx,g:dev:rx p');
    assert.equal(sh.run('sudo -u ana setfacl -m u:ana:rwx p/f').err, 'setfacl: p/f: Operation not permitted\n');
    assert.equal(sh.run('sudo setfacl -m u:bob:r p/f; echo $?').out, '0\n');
    assert.equal(sh.run('sudo -u ana touch p/new; sudo -u ana mkdir p/sub').code, 0);
    assert.equal(sh.run('getfacl -c p/new').out, 'user::rw-\nuser:ana:rwx\t#effective:rw-\ngroup::---\n' +
        'group:dev:r-x\t#effective:r--\nmask::rw-\nother::---\n\n');
    assert.equal(sh.run('stat -c "%U %A" p/new p/sub').out, 'ana -rw-rw----\nana drwxrwx---\n');
    assert.match(sh.run('getfacl -c p/sub').out, /default:user:ana:rwx\n/);
    // Student (not in dev) reads the file through the other entry only: ---.
    assert.equal(sh.run('cat p/new').code, 1);
});

test('acl: ls -l marks the files, getfacl aligns the effective rights in a terminal', () => {
    const sh = shell({tty: true});
    sh.run('touch short; setfacl -m u:nobody:rwx,group:nogroup:rwx short; chmod g=r short');
    assert.equal(sh.run('getfacl -c short').out, 'user::rw-\nuser:nobody:rwx\t\t\t#effective:r--\n' +
        'group::r--\ngroup:nogroup:rwx\t\t#effective:r--\nmask::r--\nother::r--\n\n');
    sh.run('touch plain');
    assert.match(sh.run('ls -l --color=never').out, /^-rw-r--r-- {2}1 student student 0 .* plain\n-rw-r--r--\+ 1 /m);
});

test('acl: dumps (and snapshots) carry the ACL text', () => {
    const sh = shell();
    sh.run('mkdir d; setfacl -m u:nobody:rx d; setfacl -d -m g:nogroup:rwx d; touch d/f');
    const dump = sh.dump('/home/student');
    assert.equal(dump.d.acl, 'user::rwx,user:nobody:r-x,group::r-x,mask::r-x,other::r-x');
    assert.equal(dump.d.defaultAcl, 'user::rwx,group::r-x,group:nogroup:rwx,mask::rwx,other::r-x');
    assert.equal(dump['d/f'].acl, 'user::rw-,group::r-x,group:nogroup:rwx,mask::rw-,other::r--');
    assert.equal(dump['d/f'].defaultAcl, undefined);
    sh.run('setfacl -b d/f');
    assert.equal(sh.dump('/home/student')['d/f'].acl, undefined);
});

test('acl: manual and help know the commands', () => {
    const sh = shell();
    assert.match(sh.run('man setfacl').out, /setfacl \[-bkndRLP\]/);
    assert.match(sh.run('getfacl --help').out, /^getfacl 2\.3\.2 -- get file access control lists\n/);
    assert.match(sh.run('setfacl -h').out, /--restore=file/);
});
