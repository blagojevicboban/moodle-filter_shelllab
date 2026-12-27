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
 * What the differential cases cannot show of openssl: questions on the terminal, binary data and replay.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {Shell} from '../../amd/src/engine/shell-lazy.js';
import {utf8, bytesToText} from '../../amd/src/engine/sha1-lazy.js';
import {encryptCbc, decryptCbc} from '../../amd/src/engine/aes-lazy.js';
import {buildSnapshot, serialiseSnapshot} from '../../amd/src/snapshot-lazy.js';

const run = (sh, ...lines) => lines.map((l) => sh.run(l)).pop();

test('bytes survive the text form of files', () => {
    const bytes = new Uint8Array(70000).map((b, i) => (i * 7 + (i >> 8)) & 255);
    assert.deepEqual(utf8(bytesToText(bytes)), bytes);
    for (const text of ['čćž ✓ 😀', '﻿bom']) {
        assert.equal(bytesToText(utf8(text)), text);
    }
});

test('aes: the example of FIPS 197 and a wrong key', () => {
    const key = new Uint8Array(32).map((b, i) => i);
    const plain = new Uint8Array(16).map((b, i) => i * 17);
    const secret = encryptCbc(key, new Uint8Array(16), plain);
    assert.equal(Buffer.from(secret.slice(0, 16)).toString('hex'), '8ea2b7ca516745bfeafc49904b496089');
    assert.deepEqual(decryptCbc(key, new Uint8Array(16), secret).data, plain);
    assert.equal(decryptCbc(key.map((b) => b ^ 1), new Uint8Array(16), secret).ok, false);
});

test('openssl enc: binary output, base64 and xxd keep the bytes', () => {
    const sh = new Shell();
    run(sh, 'seq 1 200 > a.txt', 'openssl enc -aes-256-cbc -pbkdf2 -k x -in a.txt -out a.enc');
    const r = run(sh, 'base64 a.enc > a.b64; base64 -d a.b64 > b.enc; xxd a.enc | xxd -r > c.enc',
        'cat b.enc | openssl enc -d -aes-256-cbc -pbkdf2 -k x > b.txt; openssl enc -d -aes-256-cbc -pbkdf2 -k x ' +
        '-in c.enc -out c.txt', 'stat -c %s a.txt a.enc');
    assert.equal(r.out, '692\n720\n');
    assert.equal(run(sh, 'for f in a.enc b.enc c.enc a.txt b.txt c.txt; do sha256sum < $f; done | uniq | wc -l').out, '2\n');
    assert.equal(r.err, '');
});

test('openssl: a snapshot with binary files is valid JSON for the verifier', () => {
    const sh = new Shell();
    run(sh, 'openssl rand -out r.bin 64');
    const json = serialiseSnapshot(buildSnapshot(sh));
    assert.doesNotMatch(json, /\\ud[c-f][0-9a-f]{2}/);
    assert.match(buildSnapshot(sh).files['/home/student/r.bin'].content, /�/);
});

test('openssl: a replayed attempt makes the same keys', () => {
    const attempt = () => {
        const sh = new Shell();
        return run(sh, 'openssl genrsa -out k.pem 1024', 'openssl rand -hex 8; cat k.pem').out;
    };
    assert.equal(attempt(), attempt());
});

test('openssl enc asks for the password on the terminal', () => {
    const sh = new Shell();
    run(sh, 'echo hi > a.txt', 'openssl enc -aes-256-cbc -pbkdf2 -in a.txt -out a.enc');
    assert.equal(sh.session.prompt, 'enter AES-256-CBC encryption password:');
    sh.run('open sesame');
    assert.equal(sh.session.prompt, 'Verifying - enter AES-256-CBC encryption password:');
    sh.run('open sesame');
    assert.equal(sh.session, null);
    assert.equal(run(sh, 'openssl enc -d -aes-256-cbc -pbkdf2 -k "open sesame" -in a.enc').out, 'hi\n');
});

test('openssl: a wrong repetition and a short pass phrase stop the command', () => {
    const sh = new Shell();
    sh.run('openssl genrsa -aes256 -out k.pem 1024');
    sh.run('abcd');
    const mismatch = sh.run('abce');
    assert.match(mismatch.out + mismatch.err, /Verify failure/);
    assert.equal(sh.run('ls').out, '');
    sh.run('openssl genrsa -aes256 -out k.pem 1024');
    const short = sh.run('abc');
    assert.match(short.out + short.err, /You must type in 4 to 1024 characters/);
});

test('openssl req asks for the subject, also with sudo', () => {
    const sh = new Shell();
    run(sh, 'openssl genrsa -out k.pem 1024', 'sudo openssl req -x509 -key k.pem -out /etc/lab.crt');
    for (const answer of ['RS', '', 'Nis', 'School', '', 'lab01', '']) {
        sh.run(answer);
    }
    assert.equal(sh.session, null);
    assert.equal(run(sh, 'openssl x509 -in /etc/lab.crt -noout -subject').out,
        'subject=C = RS, ST = Some-State, L = Nis, O = School, CN = lab01\n');
    assert.equal(run(sh, 'stat -c %U /etc/lab.crt').out, 'root\n');
});

test('openssl: pass phrases are not read from a pipe', () => {
    const sh = new Shell();
    const r = run(sh, 'echo secret | openssl enc -aes-256-cbc -pbkdf2');
    assert.equal(r.code, 1);
    assert.match(r.err, /bad password read/);
});
