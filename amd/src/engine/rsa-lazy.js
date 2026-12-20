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
 * RSA keys and PKCS#1 v1.5 signatures in the PEM formats of OpenSSL 3, so that files of the lab and of a real system
 * are exchangeable. The random numbers come from the virtual machine, so that a replayed attempt gets the same keys:
 * they are for exercises only.
 *
 * @module     filter_shelllab/engine/rsa-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {concatBytes, utf8, hexToBytes} from './sha1-lazy';
import {sha256, digestBytes, pbkdf2} from './digest-lazy';
import {encryptCbc, decryptCbc} from './aes-lazy';
import {TAG, seq, nul, octets, bits, integer, oid, oidText, parse, pem, pemBlocks, bigBytes, toBig} from './asn1-lazy';

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const E = BigInt(65537);

const OID_RSA = '1.2.840.113549.1.1.1';
const OID_PBES2 = '1.2.840.113549.1.5.13';
const OID_PBKDF2 = '1.2.840.113549.1.5.12';
const OID_HMAC_SHA256 = '1.2.840.113549.2.9';
const CIPHERS = {'2.16.840.1.101.3.4.1.2': 16, '2.16.840.1.101.3.4.1.22': 24, '2.16.840.1.101.3.4.1.42': 32};
const HMACS = {'1.2.840.113549.2.7': 'sha1', [OID_HMAC_SHA256]: 'sha256'};

const DIGEST_INFO = {
    md5: '3020300c06082a864886f70d020505000410',
    sha1: '3021300906052b0e03021a05000414',
    sha256: '3031300d060960864801650304020105000420',
};

/**
 * Random bytes of the machine: they depend on the user, the time and the number of the request.
 *
 * @param {Object} sh the Shell
 * @param {number} count
 * @returns {Uint8Array}
 */
export const randomBytes = (sh, count) => {
    const parts = [];
    for (let have = 0; have < count; have += 32) {
        sh.randomCount = (sh.randomCount || 0) + 1;
        parts.push(hexToBytes(sha256(utf8(`shelllab-random ${sh.user} ${sh.clock} ${sh.randomCount}`))));
    }
    return concatBytes(parts).slice(0, count);
};

const power = (base, exponent, modulus) => {
    let result = ONE;
    let b = base % modulus;
    for (let e = exponent; e > ZERO; e >>= ONE) {
        if (e & ONE) {
            result = result * b % modulus;
        }
        b = b * b % modulus;
    }
    return result;
};

/**
 * The inverse of a modulo m, or 0 when there is none.
 *
 * @param {BigInt} a
 * @param {BigInt} m
 * @returns {BigInt}
 */
export const inverse = (a, m) => {
    let [r, nextR] = [m, a % m];
    let [t, nextT] = [ZERO, ONE];
    while (nextR !== ZERO) {
        const q = r / nextR;
        [r, nextR] = [nextR, r - q * nextR];
        [t, nextT] = [nextT, t - q * nextT];
    }
    return r === ONE ? (t + m) % m : ZERO;
};

const SMALL = (() => {
    const primes = [];
    for (let n = 3; n < 4000; n += 2) {
        if (primes.every((p) => n % p)) {
            primes.push(n);
        }
    }
    return primes.map((p) => BigInt(p));
})();

/**
 * One round of the Miller-Rabin test.
 *
 * @param {BigInt} n odd
 * @param {BigInt} base
 * @returns {boolean} false when n is composite
 */
const passes = (n, base) => {
    let d = n - ONE;
    let s = 0;
    while (!(d & ONE)) {
        d >>= ONE;
        s++;
    }
    let x = power(base, d, n);
    if (x === ONE || x === n - ONE) {
        return true;
    }
    for (let i = 1; i < s; i++) {
        x = x * x % n;
        if (x === n - ONE) {
            return true;
        }
    }
    return false;
};

const isPrime = (n) => SMALL.every((p) => n % p !== ZERO) && [2, 3, 5, 7, 11].every((b) => passes(n, BigInt(b)));

/**
 * A prime of the given size with the two highest bits set.
 *
 * @param {Object} sh
 * @param {number} size bits
 * @returns {BigInt}
 */
const randomPrime = (sh, size) => {
    const mask = (ONE << BigInt(size)) - ONE;
    let n = (toBig(randomBytes(sh, Math.ceil(size / 8))) & mask) | (BigInt(3) << BigInt(size - 2)) | ONE;
    while ((n - ONE) % E === ZERO || !isPrime(n)) {
        n += TWO;
    }
    return n;
};

/**
 * A new key pair.
 *
 * @param {Object} sh
 * @param {number} size bits of the modulus
 * @returns {Object} n, e, d, p, q
 */
export const generateKey = (sh, size) => {
    const p = randomPrime(sh, Math.ceil(size / 2));
    let q = randomPrime(sh, Math.floor(size / 2));
    while (q === p) {
        q = randomPrime(sh, Math.floor(size / 2));
    }
    const phi = (p - ONE) * (q - ONE);
    return {n: p * q, e: E, d: inverse(E, phi), p, q};
};

export const bitLength = (n) => n.toString(2).length;

const rsaAlgorithm = () => seq(oid(OID_RSA), nul());

/**
 * The DER of the SubjectPublicKeyInfo of a key.
 *
 * @param {Object} key
 * @returns {Uint8Array}
 */
export const publicDer = (key) => seq(rsaAlgorithm(), bits(seq(integer(key.n), integer(key.e))));

/**
 * The bytes of the public key alone, whose SHA-1 is the key identifier of certificates.
 *
 * @param {Object} key
 * @returns {Uint8Array}
 */
export const publicBits = (key) => seq(integer(key.n), integer(key.e));

export const publicPem = (key) => pem('PUBLIC KEY', publicDer(key));

const privateDer = (key) => {
    const one = seq(integer(0), integer(key.n), integer(key.e), integer(key.d), integer(key.p), integer(key.q),
        integer(key.d % (key.p - ONE)), integer(key.d % (key.q - ONE)), integer(inverse(key.q, key.p)));
    return seq(integer(0), rsaAlgorithm(), octets(one));
};

/**
 * The PEM of a private key, encrypted with AES-256-CBC and PBKDF2 when there is a pass phrase.
 *
 * @param {Object} sh
 * @param {Object} key
 * @param {string|null} [phrase]
 * @returns {string}
 */
export const privatePem = (sh, key, phrase = null) => {
    if (phrase === null) {
        return pem('PRIVATE KEY', privateDer(key));
    }
    const salt = randomBytes(sh, 8);
    const iv = randomBytes(sh, 16);
    const secret = pbkdf2('sha256', utf8(phrase), salt, 2048, 32);
    const kdf = seq(oid(OID_PBKDF2), seq(octets(salt), integer(2048), seq(oid(OID_HMAC_SHA256), nul())));
    const cipher = seq(oid('2.16.840.1.101.3.4.1.42'), octets(iv));
    const data = octets(encryptCbc(secret, iv, privateDer(key)));
    return pem('ENCRYPTED PRIVATE KEY', seq(seq(oid(OID_PBES2), seq(kdf, cipher)), data));
};

const fromPkcs1 = (der) => {
    const v = parse(der).children.map((c) => toBig(c.body));
    return {n: v[1], e: v[2], d: v[3], p: v[4], q: v[5]};
};

const fromPkcs8 = (der) => {
    const [, algorithm, key] = parse(der).children;
    if (oidText(algorithm.children[0].body) !== OID_RSA) {
        throw new Error('not RSA');
    }
    return fromPkcs1(key.body);
};

const decrypted = (der, phrase) => {
    const [algorithm, data] = parse(der).children;
    const [kdf, cipher] = algorithm.children[1].children;
    const [salt, iterations, ...rest] = kdf.children[1].children;
    const prf = rest.find((c) => c.tag === TAG.SEQUENCE);
    const hash = prf ? HMACS[oidText(prf.children[0].body)] : 'sha1';
    const length = CIPHERS[oidText(cipher.children[0].body)];
    if (!hash || !length) {
        throw new Error('unsupported');
    }
    const secret = pbkdf2(hash, utf8(phrase), salt.body, Number(toBig(iterations.body)), length);
    const result = decryptCbc(secret, cipher.children[1].body, data.body);
    if (!result.ok) {
        throw new Error('bad decrypt');
    }
    return fromPkcs8(result.data);
};

/**
 * The first private key of a PEM text.
 *
 * @param {string} source
 * @returns {{key: Object|null, encrypted: Uint8Array|null}} both null when there is none
 */
export const findPrivate = (source) => {
    for (const block of pemBlocks(source)) {
        try {
            if (block.label === 'PRIVATE KEY') {
                return {key: fromPkcs8(block.der), encrypted: null};
            }
            if (block.label === 'RSA PRIVATE KEY') {
                return {key: fromPkcs1(block.der), encrypted: null};
            }
        } catch (e) {
            break;
        }
        if (block.label === 'ENCRYPTED PRIVATE KEY') {
            return {key: null, encrypted: block.der};
        }
    }
    return {key: null, encrypted: null};
};

/**
 * Decrypt a private key; null for a wrong pass phrase.
 *
 * @param {Uint8Array} der
 * @param {string} phrase
 * @returns {Object|null}
 */
export const decryptPrivate = (der, phrase) => {
    try {
        return decrypted(der, phrase);
    } catch (e) {
        return null;
    }
};

/**
 * The public key of a SubjectPublicKeyInfo.
 *
 * @param {Object} node parsed element
 * @returns {Object} n, e
 */
export const publicFromNode = (node) => {
    const [algorithm, data] = node.children;
    if (oidText(algorithm.children[0].body) !== OID_RSA) {
        throw new Error('not RSA');
    }
    const [n, e] = parse(data.body.subarray(1)).children.map((c) => toBig(c.body));
    return {n, e};
};

/**
 * The first public key of a PEM text, or null.
 *
 * @param {string} source
 * @returns {Object|null}
 */
export const findPublic = (source) => {
    const block = pemBlocks(source).find((b) => b.label === 'PUBLIC KEY');
    try {
        return block ? publicFromNode(parse(block.der)) : null;
    } catch (e) {
        return null;
    }
};

const keyBytes = (key) => Math.ceil(bitLength(key.n) / 8);

const encoded = (key, hash, message) => {
    const info = concatBytes([hexToBytes(DIGEST_INFO[hash]), digestBytes(hash, message)]);
    const fill = new Uint8Array(Math.max(keyBytes(key) - info.length - 3, 0)).fill(255);
    return toBig(concatBytes([new Uint8Array([0, 1]), fill, new Uint8Array([0]), info]));
};

const padded = (n, length) => {
    const bytes = bigBytes(n);
    return concatBytes([new Uint8Array(length - bytes.length), bytes]);
};

/**
 * The signature of a message.
 *
 * @param {Object} key private
 * @param {string} hash md5, sha1 or sha256
 * @param {Uint8Array} message
 * @returns {Uint8Array}
 */
export const sign = (key, hash, message) => {
    const m = encoded(key, hash, message);
    const a = power(m, key.d % (key.p - ONE), key.p);
    const b = power(m, key.d % (key.q - ONE), key.q);
    const h = (inverse(key.q, key.p) * (a - b + key.p * key.q)) % key.p;
    return padded(b + h * key.q, keyBytes(key));
};

/**
 * Is the signature the one of the message?
 *
 * @param {Object} key public
 * @param {string} hash
 * @param {Uint8Array} message
 * @param {Uint8Array} signature
 * @returns {boolean}
 */
export const verify = (key, hash, message, signature) => {
    const s = toBig(signature);
    return signature.length === keyBytes(key) && s < key.n && power(s, key.e, key.n) === encoded(key, hash, message);
};
