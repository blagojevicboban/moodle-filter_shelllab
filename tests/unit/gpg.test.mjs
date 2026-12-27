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
 * What the differential cases cannot show of gpg: new keys, round trips, questions on the terminal and replay.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {Shell} from '../../amd/src/engine/shell-lazy.js';
import {sha512Bytes} from '../../amd/src/engine/sha512-lazy.js';
import {edPublic, edSign, edVerify, x25519} from '../../amd/src/engine/ecc-lazy.js';
import {buildSnapshot, serialiseSnapshot} from '../../amd/src/snapshot-lazy.js';

const run = (sh, ...lines) => lines.map((l) => sh.run(l)).pop();
const base64 = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
const NEW = "gpg --batch --passphrase '' --quick-gen-key 'Ana Anic <ana@example.com>'";
const LOCKED = "gpg --batch --passphrase secret1 --quick-gen-key 'Bob Bobic <bob@example.com>'";

test('sha512, ed25519 and x25519 agree with Node', () => {
    for (const n of [0, 111, 112, 500]) {
        const data = new Uint8Array(crypto.randomBytes(n));
        assert.equal(Buffer.from(sha512Bytes(data)).toString('hex'), crypto.createHash('sha512').update(data).digest('hex'));
    }
    const key = crypto.generateKeyPairSync('ed25519').privateKey.export({format: 'jwk'});
    const message = new Uint8Array(crypto.randomBytes(40));
    const signature = edSign(base64(key.d), message);
    assert.deepEqual(edPublic(base64(key.d)), base64(key.x));
    assert.equal(Buffer.from(signature).toString('hex'),
        crypto.sign(null, message, crypto.createPrivateKey({key, format: 'jwk'})).toString('hex'));
    assert.ok(edVerify(base64(key.x), message, signature));
    signature[40] ^= 1;
    assert.ok(!edVerify(base64(key.x), message, signature));
    const other = crypto.generateKeyPairSync('x25519').privateKey.export({format: 'jwk'});
    assert.deepEqual(x25519(base64(other.d)), base64(other.x));
});

test('gpg: sign, verify, encrypt and decrypt with a new key', () => {
    const sh = new Shell();
    run(sh, NEW, 'echo hello > m.txt', 'gpg -a -b m.txt');
    assert.match(run(sh, 'gpg --verify m.txt.asc m.txt').err, /Good signature from "Ana Anic <ana@example.com>" \[ultimate\]/);
    run(sh, 'gpg -r ana -s -a -o es.asc -e m.txt');
    const r = run(sh, 'gpg -d es.asc');
    assert.equal(r.out, 'hello\n');
    assert.match(r.err, /encrypted with cv25519 key[\s\S]*Good signature/);
    run(sh, 'echo bye > m.txt');
    assert.equal(run(sh, 'gpg --verify m.txt.asc m.txt').code, 1);
});

test('gpg: another keyring needs the public key, and does not trust it', () => {
    const sh = new Shell();
    run(sh, NEW, 'echo hello > m.txt', 'gpg --clearsign m.txt', 'gpg -a --export ana > ana.asc', 'export GNUPGHOME=$HOME/other');
    assert.match(run(sh, 'gpg --verify m.txt.asc').err, /No public key/);
    run(sh, 'gpg --import ana.asc');
    assert.match(run(sh, 'gpg --verify m.txt.asc').err, /\[unknown\][\s\S]*not certified/);
    assert.match(run(sh, 'gpg --batch -r ana -e m.txt').err, /Unusable public key/);
    assert.equal(run(sh, 'gpg --trust-model always -r ana -e m.txt').code, 0);
    assert.match(run(sh, 'gpg -d m.txt.gpg').err, /No secret key/);
});

test('gpg: pass phrases protect the secret key and are remembered for a while', () => {
    const sh = new Shell();
    run(sh, LOCKED, 'echo hello > m.txt');
    assert.match(run(sh, 'gpg --batch --pinentry-mode loopback --passphrase wrong -b m.txt').err, /Bad passphrase/);
    assert.equal(run(sh, 'gpg --batch --passphrase secret1 --pinentry-mode loopback -b m.txt').code, 0);
    assert.equal(run(sh, 'gpg --batch --yes -b m.txt').code, 0);
    run(sh, ...new Array(10).fill('true'));
    assert.match(run(sh, 'gpg --batch --yes -b m.txt').err, /signing failed/);
});

test('gpg: the terminal asks for the user ID and the pass phrase', () => {
    const sh = new Shell();
    run(sh, 'gpg --gen-key');
    assert.equal(sh.session.prompt, 'Real name: ');
    for (const answer of ['Ceda Cedic', 'ceda@example.com', 'o', 'pass1', 'pass1']) {
        sh.run(answer);
    }
    assert.ok(!sh.session);
    assert.match(run(sh, 'gpg -K').out, /Ceda Cedic <ceda@example.com>/);
});

test('gpg: symmetric encryption', () => {
    const sh = new Shell();
    run(sh, 'echo hello > m.txt', 'gpg --batch --passphrase pw -c m.txt');
    assert.equal(run(sh, 'gpg --batch --passphrase pw -d m.txt.gpg').out, 'hello\n');
    assert.match(run(sh, 'gpg --batch --passphrase no -d m.txt.gpg').err, /Bad session key/);
});

test('gpg: a replay gives the same keys, and the snapshot is valid text', () => {
    const build = () => {
        const sh = new Shell();
        run(sh, NEW, 'echo hello > m.txt', 'gpg -r ana -e m.txt', 'gpg --export > ana.gpg');
        return serialiseSnapshot(buildSnapshot(sh));
    };
    const first = build();
    assert.equal(build(), first);
    assert.ok(!/\\udc[89a-f]/i.test(first));
});
