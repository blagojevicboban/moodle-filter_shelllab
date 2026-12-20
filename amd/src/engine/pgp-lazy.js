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
 * The OpenPGP formats of GnuPG (RFC 4880 and 6637) for version 4 Ed25519 keys with a cv25519 subkey: armor, packets,
 * keys, signatures and encryption. Files of the lab and of a real gpg are exchangeable; compressed data and other
 * key algorithms are not supported. The random numbers come from the virtual machine: for exercises only.
 *
 * @module     filter_shelllab/engine/pgp-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {utf8, bytesToText, concatBytes, hexToBytes, sha1} from './sha1-lazy';
import {sha256} from './digest-lazy';
import {sha512Bytes} from './sha512-lazy';
import {encryptBlockWith, decryptBlockWith} from './aes-lazy';
import {edPublic, edSign, edVerify, x25519} from './ecc-lazy';
import {randomBytes} from './rsa-lazy';
import {encodeBase64, decodeBase64} from './builtins_hash-lazy';

export const TAG = {PKESK: 1, SIGNATURE: 2, SKESK: 3, ONEPASS: 4, SECRET: 5, PUBLIC: 6, SECRET_SUB: 7, COMPRESSED: 8,
    LITERAL: 11, TRUST: 12, USERID: 13, SUBKEY: 14, SEALED: 18, AEAD: 20};

const ED_OID = hexToBytes('2b06010401da470f01');
const CV_OID = hexToBytes('2b060104019755010501');
const EDDSA = 22;
const ECDH = 18;
const HASHES = {'2': ['SHA1', (b) => hexToBytes(sha1(b))], '8': ['SHA256', (b) => hexToBytes(sha256(b))],
    '10': ['SHA512', sha512Bytes]};
const AES_SIZES = {'7': 16, '8': 24, '9': 32};

/** Data that is not what it should be. */
export class PgpError extends Error {}

const check = (condition, message = 'no valid OpenPGP data found') => {
    if (!condition) {
        throw new PgpError(message);
    }
};

const bytesOf = (...values) => new Uint8Array(values);

const number = (value, length) => {
    const out = new Uint8Array(length);
    for (let i = length - 1, v = value; i >= 0; i--, v = Math.floor(v / 256)) {
        out[i] = v % 256;
    }
    return out;
};

const toNumber = (bytes) => bytes.reduce((n, b) => n * 256 + b, 0);

export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

const mpi = (bytes) => {
    let from = 0;
    while (from < bytes.length - 1 && !bytes[from]) {
        from++;
    }
    const value = bytes.subarray(from);
    const count = value[0] ? (value.length - 1) * 8 + value[0].toString(2).length : 0;
    return concatBytes([number(count, 2), value]);
};

/** A cursor over the bytes of a packet. */
class Reader {
    constructor(data) {
        this.data = data;
        this.at = 0;
    }

    get left() {
        return this.data.length - this.at;
    }

    take(n) {
        check(n >= 0 && n <= this.left);
        this.at += n;
        return this.data.subarray(this.at - n, this.at);
    }

    byte() {
        return this.take(1)[0];
    }

    int(n) {
        return toNumber(this.take(n));
    }

    rest() {
        return this.take(this.left);
    }

    mpi(size = 0) {
        const value = this.take(Math.ceil(this.int(2) / 8));
        return value.length < size ? concatBytes([new Uint8Array(size - value.length), value]) : value;
    }
}

// Length of a packet of the new format, or of a signature subpacket (which has no partial lengths).
const newLength = (r, subpacket) => {
    const first = r.byte();
    if (first < 192) {
        return {length: first, partial: false};
    }
    if (first === 255) {
        return {length: r.int(4), partial: false};
    }
    if (first >= 224 && !subpacket) {
        return {length: 1 << (first & 31), partial: true};
    }
    return {length: ((first - 192) << 8) + r.byte() + 192, partial: false};
};

const readPacket = (r) => {
    const head = r.byte();
    check(head & 0x80);
    if (!(head & 0x40)) {
        const type = head & 3;
        const body = type === 3 ? r.rest() : r.take(r.int(1 << type));
        return {tag: (head >> 2) & 15, body};
    }
    const parts = [];
    let more = true;
    while (more) {
        const {length, partial} = newLength(r, false);
        parts.push(r.take(length));
        more = partial;
    }
    return {tag: head & 63, body: concatBytes(parts)};
};

/**
 * The packets of binary data.
 *
 * @param {Uint8Array} data
 * @returns {Array<{tag: number, body: Uint8Array}>}
 */
export const packets = (data) => {
    const r = new Reader(data);
    const list = [];
    while (r.left) {
        list.push(readPacket(r));
    }
    return list;
};

const encodedLength = (n) => {
    if (n < 192) {
        return bytesOf(n);
    }
    if (n < 8384) {
        return bytesOf(((n - 192) >> 8) + 192, (n - 192) & 255);
    }
    return concatBytes([bytesOf(255), number(n, 4)]);
};

/**
 * One packet: the old format for the tags below 16, as gpg writes them, else the new one.
 *
 * @param {number} tag
 * @param {Uint8Array} body
 * @returns {Uint8Array}
 */
export const packet = (tag, body) => {
    if (tag >= 16) {
        return concatBytes([bytesOf(0xc0 | tag), encodedLength(body.length), body]);
    }
    let type = body.length < 256 ? 0 : 1;
    if (body.length >= 65536) {
        type = 2;
    }
    return concatBytes([bytesOf(0x80 | (tag << 2) | type), number(body.length, 1 << type), body]);
};

const crc24 = (data) => {
    let crc = 0xb704ce;
    for (const b of data) {
        crc ^= b << 16;
        for (let i = 0; i < 8; i++) {
            crc <<= 1;
            if (crc & 0x1000000) {
                crc ^= 0x1864cfb;
            }
        }
    }
    return number(crc & 0xffffff, 3);
};

/**
 * ASCII armor.
 *
 * @param {string} label such as "MESSAGE"
 * @param {Uint8Array} data
 * @returns {string}
 */
export const armor = (label, data) => {
    const lines = (encodeBase64(data).match(/.{1,64}/g) || []).map((l) => `${l}\n`).join('');
    return `-----BEGIN PGP ${label}-----\n\n${lines}=${encodeBase64(crc24(data))}\n-----END PGP ${label}-----\n`;
};

const ARMOR = /^-----BEGIN PGP ([A-Z ]+)-----[ \t]*\r?\n([\s\S]*?)^-----END PGP \1-----/gm;

const unarmored = (content) => {
    const lines = content.split(/\r?\n/);
    const blank = lines.findIndex((l) => !l.trim());
    const rows = lines.slice(blank + 1).map((l) => l.trim()).filter((l) => l);
    const sum = rows.length && rows[rows.length - 1].startsWith('=') ? rows.pop().slice(1) : null;
    const decoded = decodeBase64(rows.join(''));
    check(decoded.ok && blank >= 0, 'invalid armor');
    const data = new Uint8Array(decoded.bytes);
    check(sum === null || sum === encodeBase64(crc24(data)), 'CRC error');
    return data;
};

/**
 * The packets of a file, armored or binary.
 *
 * @param {string} source
 * @returns {Array<{tag: number, body: Uint8Array}>}
 */
export const readData = (source) => {
    const blocks = Array.from(source.matchAll(ARMOR), (m) => unarmored(m[2]));
    const data = blocks.length ? concatBytes(blocks) : utf8(source);
    check(data.length > 1 && (data[0] & 0x80));
    return packets(data);
};

// Keys.

const publicBody = (key) => {
    const oid = key.algorithm === EDDSA ? ED_OID : CV_OID;
    const parts = [bytesOf(4), number(key.created, 4), bytesOf(key.algorithm, oid.length), oid,
        mpi(concatBytes([bytesOf(0x40), key.point]))];
    if (key.algorithm === ECDH) {
        parts.push(bytesOf(3, 1, key.kdf[0], key.kdf[1]));
    }
    return concatBytes(parts);
};

const framed = (body) => concatBytes([bytesOf(0x99), number(body.length, 2), body]);

export const fingerprint = (key) => sha1(framed(key.body)).toUpperCase();

export const keyId = (key) => fingerprint(key).slice(-16);

const readPublic = (r) => {
    const from = r.at;
    check(r.byte() === 4, 'unsupported key version');
    const created = r.int(4);
    const algorithm = r.byte();
    check(algorithm === EDDSA || algorithm === ECDH, 'unsupported public key algorithm');
    const oid = r.take(r.byte());
    check(same(oid, algorithm === EDDSA ? ED_OID : CV_OID), 'unknown elliptic curve');
    const point = r.mpi().slice(1);
    const key = {algorithm, created, point};
    if (algorithm === ECDH) {
        const kdf = r.take(r.byte());
        key.kdf = [kdf[1], kdf[2]];
    }
    key.body = r.data.slice(from, r.at);
    return key;
};

/**
 * String to key, the iterated and salted form.
 *
 * @param {number} hash algorithm
 * @param {string} phrase
 * @param {Uint8Array} salt 8 bytes
 * @param {number|null} code of the count, null without iterations
 * @param {number} length of the key
 * @returns {Uint8Array}
 */
const stringToKey = (hash, phrase, salt, code, length) => {
    check(HASHES[hash], 'unsupported digest algorithm');
    const unit = concatBytes([salt, utf8(phrase)]);
    const count = code === null ? unit.length : Math.max((16 + (code & 15)) << ((code >> 4) + 6), unit.length);
    check(count <= 0x4000000, 'too many S2K iterations for this lab');
    const input = new Uint8Array(count);
    for (let at = 0; at < count; at += unit.length) {
        input.set(unit.subarray(0, count - at), at);
    }
    const parts = [];
    for (let have = 0, zeros = 0; have < length; zeros++) {
        const part = HASHES[hash][1](concatBytes([new Uint8Array(zeros), input]));
        parts.push(part);
        have += part.length;
    }
    return concatBytes(parts).slice(0, length);
};

const readS2k = (r) => {
    const type = r.byte();
    const hash = r.byte();
    check(type === 0 || type === 1 || type === 3, 'unsupported S2K');
    const salt = type ? r.take(8) : new Uint8Array(0);
    const code = type === 3 ? r.byte() : null;
    return (phrase, length) => stringToKey(hash, phrase, salt, code, length);
};

const newS2k = (sh) => {
    const salt = randomBytes(sh, 8);
    return {spec: concatBytes([bytesOf(3, 8), salt, bytesOf(0x60)]), key: (phrase) => stringToKey(8, phrase, salt, 0x60, 32)};
};

// Cipher feedback mode with AES.
const cfb = (key, iv, data, decrypt) => {
    const encrypt = encryptBlockWith(key);
    const out = new Uint8Array(data.length);
    let previous = iv;
    for (let at = 0; at < data.length; at += 16) {
        const stream = encrypt(previous);
        const part = data.subarray(at, at + 16).map((b, i) => b ^ stream[i]);
        out.set(part, at);
        previous = decrypt ? data.subarray(at, at + 16) : part;
    }
    return out;
};

const checksum = (bytes) => number(bytes.reduce((n, b) => (n + b) & 0xffff, 0), 2);

/**
 * The body of a secret key packet, protected with a pass phrase unless it is empty.
 *
 * @param {Object} sh
 * @param {Object} key with secret (native bytes)
 * @param {string} phrase
 * @returns {Uint8Array}
 */
const secretBody = (sh, key, phrase) => {
    const value = mpi(key.algorithm === ECDH ? key.secret.slice().reverse() : key.secret);
    if (!phrase) {
        return concatBytes([key.body, bytesOf(0), value, checksum(value)]);
    }
    const s2k = newS2k(sh);
    const iv = randomBytes(sh, 16);
    const data = cfb(s2k.key(phrase), iv, concatBytes([value, hexToBytes(sha1(value))]), false);
    return concatBytes([key.body, bytesOf(254, 9), s2k.spec, iv, data]);
};

const nativeSecret = (key, value) => {
    const bytes = new Reader(value).mpi(32);
    return key.algorithm === ECDH ? bytes.slice().reverse() : bytes.slice();
};

/**
 * The secret of a key read from a secret key packet; null for a wrong pass phrase.
 *
 * @param {Object} key with sealed
 * @param {string} phrase
 * @returns {Uint8Array|null}
 */
export const unlock = (key, phrase) => {
    const r = new Reader(key.sealed);
    const usage = r.byte();
    if (usage === 0) {
        return nativeSecret(key, r.rest());
    }
    check(usage === 254 || usage === 255, 'unsupported protection of the secret key');
    const cipher = r.byte();
    check(AES_SIZES[cipher], 'unsupported cipher algorithm');
    const s2k = readS2k(r);
    const iv = r.take(16);
    const plain = cfb(s2k(phrase, AES_SIZES[cipher]), iv, r.rest(), true);
    const tail = usage === 254 ? 20 : 2;
    const value = plain.subarray(0, plain.length - tail);
    const expected = usage === 254 ? hexToBytes(sha1(value)) : checksum(value);
    return same(plain.subarray(plain.length - tail), expected) ? nativeSecret(key, value) : null;
};

export const isProtected = (key) => key.sealed !== undefined && key.sealed[0] !== 0;

// Signatures.

const subpacket = (type, data) => concatBytes([encodedLength(data.length + 1), bytesOf(type), data]);

const readSubpackets = (data, into) => {
    const r = new Reader(data);
    while (r.left) {
        const part = r.take(newLength(r, true).length);
        const type = part[0] & 127;
        if (into[type] === undefined) {
            into[type] = part.subarray(1);
        }
    }
};

const trailer = (hashed) => concatBytes([hashed, bytesOf(4, 0xff), number(hashed.length, 4)]);

/**
 * A signature packet over data.
 *
 * @param {Object} key primary with secret
 * @param {number} type signature class
 * @param {Uint8Array} data what is signed, without the trailer
 * @param {number} created
 * @param {Array<Uint8Array>} extra more hashed subpackets
 * @returns {Uint8Array} the body
 */
const signatureBody = (key, type, data, created, extra = []) => {
    const hashedParts = concatBytes([subpacket(33, concatBytes([bytesOf(4), hexToBytes(fingerprint(key))])),
        subpacket(2, number(created, 4)), ...extra]);
    const hashed = concatBytes([bytesOf(4, type, EDDSA, 10), number(hashedParts.length, 2), hashedParts]);
    const digest = sha512Bytes(concatBytes([data, trailer(hashed)]));
    const signature = edSign(key.secret, digest);
    const issuer = subpacket(16, hexToBytes(keyId(key)));
    return concatBytes([hashed, number(issuer.length, 2), issuer, digest.subarray(0, 2),
        mpi(signature.subarray(0, 32)), mpi(signature.subarray(32))]);
};

/**
 * The fields of a signature packet.
 *
 * @param {Uint8Array} body
 * @returns {Object} type, hash, created, issuer (key ID), issuerFingerprint, signer (address), flags, expires
 */
export const readSignature = (body) => {
    const r = new Reader(body);
    check(r.byte() === 4, 'unsupported signature version');
    const type = r.byte();
    const algorithm = r.byte();
    const hash = r.byte();
    const inside = {};
    const outside = {};
    readSubpackets(r.take(r.int(2)), inside);
    const hashed = body.slice(0, r.at);
    readSubpackets(r.take(r.int(2)), outside);
    r.take(2);
    check(algorithm === EDDSA, 'unsupported public key algorithm');
    check(HASHES[hash], 'unsupported digest algorithm');
    const value = concatBytes([r.mpi(32), r.mpi(32)]);
    const full = inside[33] ? toHex(inside[33].subarray(1)) : null;
    const issuer = full ? full.slice(-16) : toHex(inside[16] || outside[16] || new Uint8Array(8));
    return {type, hash, hashed, value, issuer, issuerFingerprint: full,
        created: inside[2] ? toNumber(inside[2]) : 0,
        signer: inside[28] ? bytesToText(inside[28]) : null,
        flags: inside[27] ? inside[27][0] : null,
        expires: inside[9] ? toNumber(inside[9]) : 0,
        hashName: HASHES[hash][0]};
};

/**
 * Is the signature the one of the data by the key?
 *
 * @param {Object} key primary
 * @param {Object} signature from readSignature
 * @param {Uint8Array} data
 * @returns {boolean}
 */
export const checkSignature = (key, signature, data) => {
    const digest = HASHES[signature.hash][1](concatBytes([data, trailer(signature.hashed)]));
    return key.algorithm === EDDSA && edVerify(key.point, digest, signature.value);
};

/**
 * The canonical form of a text for a signature of class 1.
 *
 * @param {string[]} lines
 * @returns {Uint8Array}
 */
export const canonicalText = (lines) => utf8(lines.map((l) => l.replace(/[ \t\r]+$/, '')).join('\r\n'));

const certified = (primary, uid) => {
    const name = utf8(uid);
    return concatBytes([framed(primary.body), bytesOf(0xb4), number(name.length, 4), name]);
};

const bound = (primary, sub) => concatBytes([framed(primary.body), framed(sub.body)]);

const addressOf = (uid) => {
    const m = /<([^<>]*)>/.exec(uid);
    return m ? m[1] : null;
};

/**
 * A new key: an Ed25519 primary key to sign and certify and, with a subkey, a cv25519 key to encrypt.
 *
 * @param {Object} sh
 * @param {string} uid
 * @param {Object} options
 * @param {number} options.now
 * @param {number} options.expires seconds after the creation, or 0
 * @param {number} options.subExpires the same for the subkey
 * @param {boolean} options.encryption with a subkey
 * @returns {Object} uid, primary, sub (null without), signatures {uid, sub} (bodies)
 */
export const newKey = (sh, uid, {now, expires, subExpires, encryption}) => {
    const seed = randomBytes(sh, 32);
    const primary = {algorithm: EDDSA, created: now, point: edPublic(seed), secret: seed};
    primary.body = publicBody(primary);
    const lifetime = (seconds) => (seconds ? [subpacket(9, number(seconds, 4))] : []);
    const self = signatureBody(primary, 0x13, certified(primary, uid), now, [subpacket(27, bytesOf(3)), ...lifetime(expires),
        subpacket(11, bytesOf(9, 8, 7)), subpacket(21, bytesOf(10, 9, 8)), subpacket(22, bytesOf(0)),
        subpacket(30, bytesOf(1)), subpacket(23, bytesOf(0x80))]);
    const key = {uid, primary, sub: null, signatures: {uid: self, sub: null}};
    if (encryption) {
        const scalar = randomBytes(sh, 32);
        scalar[0] &= 248;
        scalar[31] = (scalar[31] & 127) | 64;
        const sub = {algorithm: ECDH, created: now, point: x25519(scalar), secret: scalar, kdf: [8, 7]};
        sub.body = publicBody(sub);
        key.sub = sub;
        key.signatures.sub = signatureBody(primary, 0x18, bound(primary, sub), now,
            [subpacket(27, bytesOf(0x0c)), ...lifetime(subExpires)]);
    }
    return describe(key);
};

// What the self signatures say about a key.
const describe = (key) => {
    key.fingerprint = fingerprint(key.primary);
    key.id = key.fingerprint.slice(-16);
    const self = readSignature(key.signatures.uid);
    key.expires = self.expires ? key.primary.created + self.expires : 0;
    if (key.sub) {
        const binding = readSignature(key.signatures.sub);
        key.sub.fingerprint = fingerprint(key.sub);
        key.sub.id = key.sub.fingerprint.slice(-16);
        key.sub.expires = binding.expires ? key.sub.created + binding.expires : 0;
    }
    return key;
};

/**
 * The packets of a public key.
 *
 * @param {Object} key
 * @returns {Uint8Array}
 */
export const publicBlock = (key) => {
    const parts = [packet(TAG.PUBLIC, key.primary.body), packet(TAG.USERID, utf8(key.uid)),
        packet(TAG.SIGNATURE, key.signatures.uid)];
    if (key.sub) {
        parts.push(packet(TAG.SUBKEY, key.sub.body), packet(TAG.SIGNATURE, key.signatures.sub));
    }
    return concatBytes(parts);
};

/**
 * The packets of a secret key. The keys carry either their secret (new keys) or the sealed form that was read.
 *
 * @param {Object} sh
 * @param {Object} key
 * @param {string} [phrase] for a new key
 * @returns {Uint8Array}
 */
export const secretBlock = (sh, key, phrase = '') => {
    const body = (k) => (k.sealed ? concatBytes([k.body, k.sealed]) : secretBody(sh, k, phrase));
    const parts = [packet(TAG.SECRET, body(key.primary)), packet(TAG.USERID, utf8(key.uid)),
        packet(TAG.SIGNATURE, key.signatures.uid)];
    if (key.sub) {
        parts.push(packet(TAG.SECRET_SUB, body(key.sub)), packet(TAG.SIGNATURE, key.signatures.sub));
    }
    return concatBytes(parts);
};

const readKeyPacket = (p) => {
    const r = new Reader(p.body);
    const key = readPublic(r);
    if (p.tag === TAG.SECRET || p.tag === TAG.SECRET_SUB) {
        key.sealed = r.rest().slice();
    }
    return key;
};

// Take a signature of the primary key over the user ID or the subkey that came before it.
const attach = (key, body) => {
    let s;
    try {
        s = readSignature(body);
    } catch (e) {
        return;
    }
    if (s.issuer !== keyId(key.primary)) {
        return;
    }
    if (s.type >= 0x10 && s.type <= 0x13 && key.uid !== null && !key.signatures.uid && !key.sub) {
        if (checkSignature(key.primary, s, certified(key.primary, key.uid))) {
            key.signatures.uid = body.slice();
        }
    } else if (s.type === 0x18 && key.sub && checkSignature(key.primary, s, bound(key.primary, key.sub))) {
        key.signatures.sub = body.slice();
    }
};

/**
 * The keys of a list of packets, public or secret. Keys without a valid self signature are left out.
 *
 * @param {Array} list of packets
 * @returns {{keys: Array, skipped: number}}
 */
export const readKeys = (list) => {
    const found = [];
    let key = null;
    for (const p of list) {
        if (p.tag === TAG.PUBLIC || p.tag === TAG.SECRET) {
            try {
                key = {primary: readKeyPacket(p), uid: null, sub: null, signatures: {uid: null, sub: null},
                    secret: p.tag === TAG.SECRET};
            } catch (e) {
                key = {broken: e.message};
            }
            found.push(key);
        } else if (key === null || key.broken) {
            continue;
        } else if (p.tag === TAG.USERID && key.uid === null) {
            key.uid = bytesToText(p.body);
        } else if ((p.tag === TAG.SUBKEY || p.tag === TAG.SECRET_SUB) && !key.sub) {
            const sub = readKeyPacket(p);
            key.sub = sub.algorithm === ECDH ? sub : null;
        } else if (p.tag === TAG.SIGNATURE) {
            attach(key, p.body);
        }
    }
    const keys = found.filter((k) => !k.broken && k.signatures.uid);
    for (const k of keys) {
        if (!k.signatures.sub) {
            k.sub = null;
        }
        describe(k);
    }
    return {keys, skipped: found.length - keys.length};
};

// Messages.

/**
 * The signature packet of a document.
 *
 * @param {Object} key with an unlocked primary
 * @param {Uint8Array} data
 * @param {number} now
 * @param {boolean} [text] a signature of class 1 over canonical text
 * @returns {Uint8Array} the packet
 */
export const documentSignature = (key, data, now, text = false) => {
    const address = addressOf(key.uid);
    const extra = address === null ? [] : [subpacket(28, utf8(address))];
    return packet(TAG.SIGNATURE, signatureBody(key.primary, text ? 1 : 0, data, now, extra));
};

export const literal = (name, data, now) => {
    const file = utf8(name).subarray(0, 255);
    return packet(TAG.LITERAL, concatBytes([bytesOf(0x62, file.length), file, number(now, 4), data]));
};

/**
 * The content of a literal data packet.
 *
 * @param {Uint8Array} body
 * @returns {Uint8Array}
 */
export const literalData = (body) => {
    const r = new Reader(body);
    r.byte();
    r.take(r.byte());
    r.take(4);
    return r.rest();
};

/**
 * A signed message: one-pass signature, data and signature.
 *
 * @param {Object} key unlocked
 * @param {string} name of the file
 * @param {Uint8Array} data
 * @param {number} now
 * @returns {Uint8Array}
 */
export const signedMessage = (key, name, data, now) => concatBytes([
    packet(TAG.ONEPASS, concatBytes([bytesOf(3, 0, 10, EDDSA), hexToBytes(key.id), bytesOf(1)])),
    literal(name, data, now), documentSignature(key, data, now)]);

// AES key wrap (RFC 3394).
const wrap = (kek, data) => {
    const encrypt = encryptBlockWith(kek);
    const r = [];
    for (let i = 0; i < data.length; i += 8) {
        r.push(data.slice(i, i + 8));
    }
    let a = new Uint8Array(8).fill(0xa6);
    for (let t = 1; t <= 6 * r.length; t++) {
        const i = (t - 1) % r.length;
        const b = encrypt(concatBytes([a, r[i]]));
        const count = number(t, 8);
        a = b.slice(0, 8).map((v, k) => v ^ count[k]);
        r[i] = b.slice(8);
    }
    return concatBytes([a, ...r]);
};

const unwrap = (kek, data) => {
    const decrypt = decryptBlockWith(kek);
    let a = data.slice(0, 8);
    const r = [];
    for (let i = 8; i < data.length; i += 8) {
        r.push(data.slice(i, i + 8));
    }
    for (let t = 6 * r.length; t >= 1; t--) {
        const i = (t - 1) % r.length;
        const count = number(t, 8);
        const b = decrypt(concatBytes([a.map((v, k) => v ^ count[k]), r[i]]));
        a = b.slice(0, 8);
        r[i] = b.slice(8);
    }
    return a.every((v) => v === 0xa6) ? concatBytes(r) : null;
};

const wrappingKey = (sub, shared) => {
    const param = concatBytes([bytesOf(CV_OID.length), CV_OID, bytesOf(ECDH, 3, 1, sub.kdf[0], sub.kdf[1]),
        utf8('Anonymous Sender    '), hexToBytes(sub.fingerprint)]);
    check(HASHES[sub.kdf[0]] && AES_SIZES[sub.kdf[1]], 'unsupported key derivation');
    return HASHES[sub.kdf[0]][1](concatBytes([bytesOf(0, 0, 0, 1), shared, param])).slice(0, AES_SIZES[sub.kdf[1]]);
};

/**
 * The session key encrypted to the subkey of a recipient.
 *
 * @param {Object} sh
 * @param {Object} sub
 * @param {Uint8Array} session
 * @returns {Uint8Array} the packet
 */
export const recipientPacket = (sh, sub, session) => {
    const scalar = randomBytes(sh, 32);
    const shared = x25519(scalar, sub.point);
    const message = concatBytes([bytesOf(9), session, checksum(session)]);
    const pad = 8 - (message.length % 8);
    const wrapped = wrap(wrappingKey(sub, shared), concatBytes([message, new Uint8Array(pad).fill(pad)]));
    return packet(TAG.PKESK, concatBytes([bytesOf(3), hexToBytes(sub.id), bytesOf(ECDH),
        mpi(concatBytes([bytesOf(0x40), x25519(scalar)])), bytesOf(wrapped.length), wrapped]));
};

/**
 * The key ID a PKESK packet is for.
 *
 * @param {Uint8Array} body
 * @returns {string}
 */
export const recipientId = (body) => toHex(body.subarray(1, 9));

const session = (cipher, key) => {
    check(AES_SIZES[cipher] === key.length, 'unsupported cipher algorithm');
    return {cipher, key};
};

/**
 * Decrypt the session key of a PKESK packet.
 *
 * @param {Object} sub with secret
 * @param {Uint8Array} body
 * @returns {{cipher: number, key: Uint8Array}}
 */
export const recipientSession = (sub, body) => {
    const r = new Reader(body);
    r.take(9);
    check(r.byte() === ECDH, 'unsupported public key algorithm');
    const point = r.mpi().slice(1);
    const message = unwrap(wrappingKey(sub, x25519(sub.secret, point)), r.take(r.byte()).slice());
    check(message, 'Wrong secret key used');
    const plain = message.subarray(0, message.length - message[message.length - 1]);
    return session(plain[0], plain.slice(1, plain.length - 2));
};

/**
 * The session key of a pass phrase, with its SKESK packet.
 *
 * @param {Object} sh
 * @param {string} phrase
 * @returns {{key: Uint8Array, packet: Uint8Array}}
 */
export const passSession = (sh, phrase) => {
    const s2k = newS2k(sh);
    return {key: s2k.key(phrase), packet: packet(TAG.SKESK, concatBytes([bytesOf(4, 9), s2k.spec]))};
};

/**
 * The session key of a SKESK packet.
 *
 * @param {Uint8Array} body
 * @param {string} phrase
 * @returns {{cipher: number, key: Uint8Array}|null} null when the wrapped session key does not open
 */
export const phraseSession = (body, phrase) => {
    const r = new Reader(body);
    check(r.byte() === 4, 'unsupported session key packet');
    const cipher = r.byte();
    check(AES_SIZES[cipher], 'unsupported cipher algorithm');
    const key = readS2k(r)(phrase, AES_SIZES[cipher]);
    if (!r.left) {
        return {cipher, key};
    }
    const plain = cfb(key, new Uint8Array(16), r.rest(), true);
    return AES_SIZES[plain[0]] === plain.length - 1 ? {cipher: plain[0], key: plain.slice(1)} : null;
};

const MDC = bytesOf(0xd3, 0x14);

/**
 * Packets encrypted with integrity protection.
 *
 * @param {Object} sh
 * @param {Uint8Array} key session key
 * @param {Uint8Array} data packets
 * @returns {Uint8Array} the packet
 */
export const sealed = (sh, key, data) => {
    const random = randomBytes(sh, 16);
    const body = concatBytes([random, random.subarray(14), data, MDC]);
    const plain = concatBytes([body, hexToBytes(sha1(body))]);
    return packet(TAG.SEALED, concatBytes([bytesOf(1), cfb(key, new Uint8Array(16), plain, false)]));
};

/**
 * The packets inside encrypted data; null for a wrong key or damaged data.
 *
 * @param {Uint8Array} key
 * @param {Uint8Array} body of the SEIPD packet
 * @returns {Array|null}
 */
export const opened = (key, body) => {
    check(body[0] === 1, 'unsupported encrypted data');
    const plain = cfb(key, new Uint8Array(16), body.subarray(1), true);
    const end = plain.length - 20;
    if (end < 20 || !same(plain.subarray(end), hexToBytes(sha1(plain.subarray(0, end))))) {
        return null;
    }
    return packets(plain.slice(18, end - 2));
};
