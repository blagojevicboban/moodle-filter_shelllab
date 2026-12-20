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
 * Unit tests of the phase 1 commands that the differential test cannot cover: tree (not installed in WSL), the full
 * stat output, accounts (they need root), the manual, the editor, tar listings and longer sed and awk programs.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {Shell} from '../../amd/src/engine/shell-lazy.js';
import {Vfs, FsError} from '../../amd/src/engine/vfs-lazy.js';

const shell = (options = {}) => new Shell(Object.assign({t: (key) => key}, options));

test('tree draws the directory structure', () => {
    const sh = shell();
    sh.run('mkdir -p p/a/b p/c; touch p/a/f p/.hidden p/c/g; ln -s a p/link');
    assert.equal(sh.run('tree p').out, 'p\n├── a\n│   ├── b\n│   └── f\n├── c\n│   └── g\n└── link -> a\n\n' +
        '3 directories, 3 files\n');
    assert.equal(sh.run('tree -d -L 1 p').out, 'p\n├── a\n└── c\n\n2 directories\n');
    assert.match(sh.run('tree -a p').out, /\.hidden/);
    assert.equal(sh.run('tree -L 1 p/c').out, 'p/c\n└── g\n\n0 directories, 1 file\n');
});

test('stat prints the GNU layout', () => {
    const sh = shell();
    sh.run('echo hello > f; chmod 640 f');
    const out = sh.run('stat f').out;
    assert.match(out, /^ {2}File: f\n {2}Size: 6 {9}\tBlocks: 8 {10}IO Block: 4096 {3}regular file\n/);
    assert.match(out, /Access: \(0640\/-rw-r-----\) {2}Uid: \( 1000\/ student\) {3}Gid: \( 1000\/ student\)/);
    assert.match(out, /Modify: 2026-01-01 00:01:00\.000000000 \+0000/);
    sh.run('ln -s f l; touch empty');
    assert.match(sh.run('stat l').out, /File: 'l' -> 'f'/);
    assert.equal(sh.run('stat -c %F empty').out, 'regular empty file\n');
    assert.equal(sh.run('stat --printf="%n|%a\\n" f').out, 'f|640\n');
});

test('hard links share the inode and survive the removal of a name', () => {
    const vfs = new Vfs();
    vfs.writeFile('/a', '/', 'x');
    vfs.link('/a', '/b', '/');
    assert.equal(vfs.get('/a', '/').nlink, 2);
    vfs.unlink('/a', '/');
    assert.equal(vfs.readFile('/b', '/'), 'x');
    assert.equal(vfs.get('/b', '/').nlink, 1);
    assert.throws(() => vfs.link('/', '/c', '/'), (e) => e instanceof FsError && e.code === 'EPERM');
    vfs.mkdir('/d', '/');
    vfs.mkdir('/d/e', '/');
    assert.throws(() => vfs.rename('/d', '/d/e/f', '/'), (e) => e.code === 'EINVAL');
    vfs.rename('/b', '/d/b', '/');
    assert.equal(vfs.readFile('/d/b', '/'), 'x');
});

test('accounts need root and keep /etc/passwd and /etc/group up to date', () => {
    const sh = shell();
    const denied = sh.run('useradd bob');
    assert.equal(denied.code, 1);
    assert.equal(denied.err, 'useradd: Permission denied.\nuseradd: cannot lock /etc/passwd; try again later.\n');
    assert.equal(sh.run('sudo groupadd devs').code, 0);
    assert.equal(sh.run('sudo useradd -m -s /bin/bash -G devs bob').code, 0);
    assert.equal(sh.run('id bob').out, 'uid=1001(bob) gid=1002(bob) groups=1002(bob),1001(devs)\n');
    assert.match(sh.run('cat /etc/passwd').out, /^bob:x:1001:1002::\/home\/bob:\/bin\/bash$/m);
    assert.match(sh.run('grep devs /etc/group').out, /^devs:x:1001:bob$/m);
    assert.equal(sh.run('ls -ld /home/bob | cut -c1-10').out, 'drwxr-x---\n');
    assert.equal(sh.run('sudo useradd bob').err, "useradd: user 'bob' already exists\n");
    assert.equal(sh.run('sudo usermod -aG devs student; groups student').out, 'student : student devs\n');
    assert.equal(sh.run('sudo usermod -a student').code, 2);
    assert.equal(sh.run('sudo usermod -aG nope student').err, "usermod: group 'nope' does not exist\n");
    assert.equal(sh.run('sudo userdel -r bob; id bob').err, "id: 'bob': no such user\n");
    assert.equal(sh.run('ls /home').out, 'student\n');
    assert.equal(sh.run('passwd').out, 'passwd: password updated successfully\n');
    assert.equal(sh.run('passwd root').code, 1);
    assert.equal(sh.run('sudo groupdel devs; grep -c devs /etc/group').out, '0\n');
});

test('the manual, help and whatis', () => {
    const sh = shell();
    assert.equal(sh.run('man ls').out, 'LS(1)\n\nman_name\n    ls - man_ls\n\nman_synopsis\n' +
        '    ls [-alhdR1F] [--color[=WHEN]] [FILE]...\n\n');
    const missing = sh.run('man nope');
    assert.equal(missing.err, 'No manual entry for nope\n');
    assert.equal(missing.code, 16);
    assert.equal(sh.run('help cd').out, 'cd: cd [dir]\n    man_cd\n');
    assert.match(sh.run('help ls').err, /help: no help topics match `ls'/);
    assert.match(sh.run('help').out, /^help_intro\n\n alias/);
    assert.equal(sh.run('whatis rm').out, 'rm              (1)  - man_rm\n');
});

test('nano asks the terminal for the editor and saving goes through the file system', () => {
    const sh = shell({tty: true});
    sh.run('echo old > f');
    const r = sh.run('nano f');
    assert.deepEqual(r.edit, {path: '/home/student/f', content: 'old\n', readonly: false, name: 'f', uid: 1000});
    assert.equal(sh.saveEdit(r.edit.path, 'new\n', r.edit.uid), null);
    assert.equal(sh.run('cat f').out, 'new\n');
    assert.equal(sh.edits.length, 1);
    assert.equal(sh.run('nano').err, 'nano: msg_editor_usage\n');
    assert.equal(sh.run('nano /etc').code, 1);
    const root = sh.run('sudo nano /etc/motd');
    assert.equal(root.edit.uid, 0);
    assert.equal(sh.saveEdit(root.edit.path, 'Welcome\n', root.edit.uid), null);
    assert.equal(sh.run('ls -l /etc/motd | cut -c1-25').out, '-rw-r--r-- 1 root root 8 \n');
    assert.match(sh.saveEdit('/etc/passwd', 'x'), /Permission denied/);
    assert.equal(shell().run('nano f').err, 'nano: msg_editor_terminal\n');
});

test('tar lists archives in long format and extracts single members', () => {
    const sh = shell();
    sh.run('mkdir -p p/a; echo one > p/a/f; echo two > p/g');
    sh.run('tar czf p.tgz p');
    assert.equal(sh.run('tar tvzf p.tgz').out,
        'drwxr-xr-x student/student   0 2026-01-01 00:01 p/\n' +
        'drwxr-xr-x student/student   0 2026-01-01 00:01 p/a/\n' +
        '-rw-r--r-- student/student   4 2026-01-01 00:01 p/a/f\n' +
        '-rw-r--r-- student/student   4 2026-01-01 00:01 p/g\n');
    sh.run('mkdir out');
    assert.equal(sh.run('tar xzf p.tgz -C out p/g; ls -R out').out, 'out:\np\n\nout/p:\ng\n');
    assert.equal(sh.run('tar xf p.tgz nope').err, 'tar: nope: Not found in archive\n' +
        'tar: Exiting with failure status due to previous errors\n');
    assert.equal(sh.run('tar cf x.tar').code, 2);
});

test('longer sed programs: hold space, N/P/D, branches and ranges', () => {
    const sh = shell();
    sh.run('printf "a\\nb\\nc\\nd\\n" > f');
    assert.equal(sh.run("sed -n '1!G;h;$p' f").out, 'd\nc\nb\na\n');
    assert.equal(sh.run("sed '$!N;P;D' f").out, 'a\nb\nc\nd\n');
    assert.equal(sh.run("sed ':a;N;$!ba;s/\\n/,/g' f").out, 'a,b,c,d\n');
    assert.equal(sh.run("sed -n '/b/,/c/p' f").out, 'b\nc\n');
    assert.equal(sh.run("sed '2,3c\\changed' f").out, 'a\nchanged\nd\n');
    assert.equal(sh.run("sed -n '0~2p' f").out, 'b\nd\n');
    assert.equal(sh.run("sed '1~3d' f").out, 'b\nc\n');
    assert.equal(sh.run("sed -s -n '$p' f f").out, 'd\nd\n');
    assert.equal(sh.run("sed 's/[a-c]/X/2g' <<< abcabc").out, 'aXXXXX\n');
    assert.equal(sh.run("sed 'y/abc/ABC/;s/B/[&]/' <<< abc").out, 'A[B]C\n');
    assert.equal(sh.run("sed -n 'l' <<< $'a\\tb'").out, 'a\\tb$\n');
    assert.equal(sh.run("sed 'b end; s/a/X/; :end' <<< a").out, 'a\n');
    assert.equal(sh.run("sed 'Z' f").err, 'sed: -e expression #1, char 1: unknown command: `Z\'\n');
});

test('longer awk programs: functions, arrays, getline, pipes and ranges', () => {
    const sh = shell();
    sh.run('printf "b 2\\na 10\\nc 1\\n" > f');
    assert.equal(sh.run("awk 'function sq(x) { return x * x } { print sq($2) }' f").out, '4\n100\n1\n');
    assert.equal(sh.run("awk '{ s[$1] = $2 } END { n = 0; for (k in s) n++; print n, (\"a\" in s), (\"z\" in s) }' f").out,
        '3 1 0\n');
    assert.equal(sh.run("awk '{ print $1 | \"sort\" }' f").out, 'a\nb\nc\n');
    assert.equal(sh.run("awk 'BEGIN { while ((getline line < \"f\") > 0) n++; print n }'").out, '3\n');
    assert.equal(sh.run("awk 'BEGIN { \"echo hi\" | getline x; print x; system(\"echo sys\") }'").out, 'hi\nsys\n');
    assert.equal(sh.run("awk 'NR==1, NR==2 { print NR }' f").out, '1\n2\n');
    assert.equal(sh.run("awk '{ $2 = \"\"; print; print NF }' f | head -2").out, 'b \n2\n');
    assert.equal(sh.run("awk 'BEGIN { printf \"%5.1f|%-3s|%c|%x\\n\", 3.14159, \"ab\", 65, 255 }'").out, '  3.1|ab |A|ff\n');
    assert.equal(sh.run("awk 'BEGIN { x = \"3x\"; print x + 1, length(\"ćao\"), substr(\"hello\", 0, 2) }'").out, '4 3 h\n');
    assert.equal(sh.run("awk 'BEGIN { print 1/3; print 100000 * 100000; OFMT=\"%.2f\"; print 1/3 }'").out,
        '0.333333\n10000000000\n0.33\n');
    assert.equal(sh.run("awk 'BEGIN { print gensub(/(a)(b)/, \"\\\\2\\\\1\", \"g\", \"abab\") }'").out, 'baba\n');
    assert.equal(sh.run("awk 'BEGIN { print 1/0 }'").err, 'awk: cmd. line:1: fatal: division by zero attempted\n');
    assert.equal(sh.run("awk 'END { print NR }' f").out, '3\n');
    assert.equal(sh.run("awk 'BEGIN { exit 3 } END { print \"end\" }'").out, 'end\n');
    assert.equal(sh.run("awk 'BEGIN { exit 3 }'; echo $?").out, '3\n');
});

test('printf builtin: formats, reuse of the format and %q', () => {
    const sh = shell();
    assert.equal(sh.run('printf "%s=%d;" a 1 b 2; echo').out, 'a=1;b=2;\n');
    assert.equal(sh.run('printf "%q\\n" "it\'s" ""').out, "it\\'s\n''\n");
    assert.equal(sh.run('printf "%5.2s|%-4d|%+d|%#o\\n" abc 7 3 8').out, '   ab|7   |+3|010\n');
    assert.equal(sh.run("printf '%d\\n' \"'A\"").out, '65\n');
    assert.equal(sh.run('printf "%b" "a\\cb"; echo').out, 'a\n');
    assert.equal(sh.run('printf "%g %g %g\\n" 0.0001 123456789 2.5').out, '0.0001 1.23457e+08 2.5\n');
});

test('find prints with -printf and skips with -prune', () => {
    const sh = shell();
    sh.run('mkdir -p p/skip p/keep; touch p/skip/a p/keep/b');
    assert.equal(sh.run('find p -name skip -prune -o -type f -print').out, 'p/keep/b\n');
    assert.equal(sh.run('find p -type f -printf "%f %d\\n"').out, 'b 2\na 2\n');
    assert.equal(sh.run('find p -maxdepth 1 -type d -name "k*" -exec ls {} \\;').out, 'b\n');
});
