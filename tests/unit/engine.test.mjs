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
 * Unit tests of the engine pieces: SHA-1, line diff and merge, file system, parser and shell limits.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {sha1, utf8, gitObjectId} from '../../amd/src/engine/sha1-lazy.js';
import {merge3, countChanges} from '../../amd/src/engine/textdiff-lazy.js';
import {Vfs, FsError} from '../../amd/src/engine/vfs-lazy.js';
import {parse, tokenize, ParseError} from '../../amd/src/engine/parser-lazy.js';
import {Shell, DEFAULT_CLOCK, CLOCK_STEP} from '../../amd/src/engine/shell-lazy.js';
import {posixToJs} from '../../amd/src/engine/builtins_text-lazy.js';
import {applyMode} from '../../amd/src/engine/builtins_fs-lazy.js';

test('SHA-1 matches the standard vectors and git blob ids', () => {
    assert.equal(sha1(utf8('')), 'da39a3ee5e6b4b0d3255bfef95601890afd80709');
    assert.equal(sha1(utf8('abc')), 'a9993e364706816aba3e25717850c26c9cd0d89d');
    assert.equal(sha1(utf8('a'.repeat(1000))), '291e9a6c66994949b57ba5e650361e98fc36b1ba');
    // git hash-object of "hello\n" and of an empty tree.
    assert.equal(gitObjectId('blob', utf8('hello\n')), 'ce013625030ba8dba906f756967f9e9ca394464a');
    assert.equal(gitObjectId('tree', new Uint8Array(0)), '4b825dc642cb6eb9a060e54bf8d69288fbee4904');
    assert.equal(gitObjectId('blob', utf8('ćšž\n')).length, 40);
});

test('three-way merge: clean on different lines, conflict on the same line', () => {
    const base = 'a\nb\nc\nd\ne\n';
    const clean = merge3(base, 'A\nb\nc\nd\ne\n', 'a\nb\nc\nd\nE\n', {ours: 'HEAD', theirs: 'f'});
    assert.equal(clean.conflicts, 0);
    assert.equal(clean.text, 'A\nb\nc\nd\nE\n');
    const conflict = merge3('x\n', 'ours\n', 'theirs\n', {ours: 'HEAD', theirs: 'f'});
    assert.equal(conflict.conflicts, 1);
    assert.equal(conflict.text, '<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> f\n');
    assert.deepEqual(countChanges('a\nb\n', 'a\nc\nd\n'), {added: 2, deleted: 1});
});

test('the file system enforces permissions, quotas and symbolic link loops', () => {
    const vfs = new Vfs({limits: {files: 10, bytes: 100, fileBytes: 50}});
    vfs.mkdir('/home', '/');
    vfs.writeFile('/home/a', '/', 'x'.repeat(50));
    // Like a full disk: the file is created, the write fails.
    assert.throws(() => vfs.writeFile('/home/b', '/', 'x'.repeat(51)), (e) => e instanceof FsError && e.code === 'EDQUOT');
    assert.equal(vfs.readFile('/home/b', '/'), '');
    vfs.symlink('/home/l2', '/home/l1', '/');
    vfs.symlink('/home/l1', '/home/l2', '/');
    assert.throws(() => vfs.readFile('/home/l1', '/'), (e) => e.code === 'ELOOP');
    vfs.uid = 1000;
    assert.throws(() => vfs.writeFile('/home/c', '/', ''), (e) => e.code === 'EACCES');
    vfs.uid = 0;
    // Nodes: /, /home, a, b, l1, l2 and four more make ten.
    for (let i = 0; i < 4; i++) {
        vfs.writeFile(`/home/f${i}`, '/', '');
    }
    assert.throws(() => vfs.writeFile('/home/g', '/', ''), (e) => e.code === 'EDQUOT');
});

test('the parser builds pipelines and reports syntax errors', () => {
    const tree = parse('A=1 grep -v x < in.txt | wc -l > out 2>&1 && echo ok; echo "$HOME"');
    assert.equal(tree.items.length, 2);
    const first = tree.items[0].node;
    assert.equal(first.first.commands.length, 2);
    assert.equal(first.first.commands[0].assigns[0].name, 'A');
    assert.deepEqual(first.first.commands[1].redirs.map((r) => [r.fd, r.op]), [[null, '>'], [2, '>&']]);
    assert.equal(first.rest[0].op, '&&');
    assert.throws(() => parse('echo | | x'), (e) => e instanceof ParseError && !e.incomplete);
    assert.throws(() => parse('echo "open'), (e) => e instanceof ParseError && e.incomplete);
    assert.equal(tokenize("echo 'a b'\\ c")[1].parts.map((p) => p.v).join(''), 'a b c');
});

test('POSIX regular expressions become JavaScript ones', () => {
    assert.equal(posixToJs('a+b', false), 'a\\+b');
    assert.equal(posixToJs('a\\+b', false), 'a+b');
    assert.equal(posixToJs('a+b', true), 'a+b');
    assert.equal(posixToJs('\\(ab\\)\\{2\\}', false), '(ab){2}');
    assert.equal(posixToJs('*x', false), '\\*x');
    assert.equal(posixToJs('[[:digit:]]', false), '[0-9]');
});

test('chmod modes', () => {
    assert.equal(applyMode('755', 0o644, false, 0o022), 0o755);
    assert.equal(applyMode('u+x,go-r', 0o644, false, 0o022), 0o700);
    assert.equal(applyMode('+w', 0o444, false, 0o022), 0o644);
    assert.equal(applyMode('a=r', 0o755, false, 0o022), 0o444);
    assert.equal(applyMode('g=u', 0o640, false, 0o022), 0o660);
    assert.equal(applyMode('xyz', 0o644, false, 0o022), null);
});

test('the shell counts steps, limits output and moves the clock per line', () => {
    const sh = new Shell({limits: {steps: 3}, t: (key) => key});
    const r = sh.run('true; true; true; true');
    assert.match(r.err, /msg_steps/);
    assert.equal(r.code, 130);
    assert.equal(sh.clock, DEFAULT_CLOCK + CLOCK_STEP);
    sh.run('');
    assert.equal(sh.clock, DEFAULT_CLOCK + CLOCK_STEP, 'an empty line does not move the clock');
    assert.equal(sh.history.length, 1);
    const big = new Shell({limits: {fileBytes: 10}, t: (key) => key});
    const q = big.run('echo 0123456789abc > f');
    assert.match(q.err, /msg_quota/);
    const inc = big.run('echo "not closed');
    assert.equal(inc.incomplete, true);
});

test('ls on a terminal lays out columns', () => {
    const sh = new Shell({tty: true, columns: 20});
    sh.run('touch alpha beta gamma delta epsilon');
    // The same as GNU ls -C -w 20, -w 23 and -w 30 (tabs of width 8 for padding).
    assert.equal(sh.run('ls').out, 'alpha  epsilon\nbeta   gamma\ndelta\n');
    sh.columns = 23;
    assert.equal(sh.run('ls').out, 'alpha  delta\tgamma\nbeta   epsilon\n');
    sh.columns = 30;
    sh.run('touch a1 a2 a3 b4 b5 c6 c7 d8 e9 f10 g11');
    assert.equal(sh.run('ls').out, 'a1     b4    c7     epsilon\na2     b5    d8     f10\n' +
        'a3     beta  delta  g11\nalpha  c6    e9     gamma\n');
});

test('git log decorates on a terminal', () => {
    const sh = new Shell({tty: true});
    sh.run('git init -q; echo a > a; git add a; git commit -q -m one; git branch side');
    assert.match(sh.run('git log --oneline').out, /^[0-9a-f]{7} \(HEAD -> main, side\) one\n$/);
});
