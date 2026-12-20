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
 * Synchronous MD5 and SHA-256, for md5sum and sha256sum (Web Crypto is asynchronous and has no MD5).
 *
 * @module     filter_shelllab/engine/digest-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {sha1, concatBytes, hexToBytes} from './sha1-lazy';

/**
 * Pad a message to whole 64-byte blocks and write its length in bits.
 *
 * @param {Uint8Array} bytes
 * @param {boolean} little byte order of the length
 * @returns {DataView}
 */
const pad = (bytes, little) => {
    const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    const high = Math.floor(bytes.length / 0x20000000);
    const low = (bytes.length * 8) >>> 0;
    view.setUint32(padded.length - 8, little ? low : high, little);
    view.setUint32(padded.length - 4, little ? high : low, little);
    return view;
};

const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const MD5_K = Array.from({length: 64}, (unused, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);

/**
 * MD5 of bytes, as 32 lowercase hexadecimal digits.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export const md5 = (bytes) => {
    const view = pad(bytes, true);
    const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
    for (let block = 0; block < view.byteLength; block += 64) {
        let [a, b, c, d] = h;
        for (let i = 0; i < 64; i++) {
            let f;
            let g;
            if (i < 16) {
                f = (b & c) | (~b & d);
                g = i;
            } else if (i < 32) {
                f = (d & b) | (~d & c);
                g = (5 * i + 1) % 16;
            } else if (i < 48) {
                f = b ^ c ^ d;
                g = (3 * i + 5) % 16;
            } else {
                f = c ^ (b | ~d);
                g = (7 * i) % 16;
            }
            const sum = (a + f + MD5_K[i] + view.getUint32(block + g * 4, true)) >>> 0;
            const s = MD5_SHIFTS[(i >> 4) * 4 + (i % 4)];
            a = d;
            d = c;
            c = b;
            b = (b + ((sum << s) | (sum >>> (32 - s)))) >>> 0;
        }
        [a, b, c, d].forEach((v, i) => {
            h[i] = (h[i] + v) >>> 0;
        });
    }
    const out = new DataView(new ArrayBuffer(16));
    h.forEach((v, i) => out.setUint32(i * 4, v, true));
    return Array.from(new Uint8Array(out.buffer), (v) => v.toString(16).padStart(2, '0')).join('');
};

const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const rotr = (x, n) => (x >>> n) | (x << (32 - n));

/**
 * SHA-256 of bytes, as 64 lowercase hexadecimal digits.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export const sha256 = (bytes) => {
    const view = pad(bytes, false);
    const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Uint32Array(64);
    for (let block = 0; block < view.byteLength; block += 64) {
        for (let i = 0; i < 64; i++) {
            if (i < 16) {
                w[i] = view.getUint32(block + i * 4);
                continue;
            }
            const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = w[i - 16] + s0 + w[i - 7] + s1;
        }
        let [a, b, c, d, e, f, g, last] = h;
        for (let i = 0; i < 64; i++) {
            const e1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            const t1 = (last + e1 + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) >>> 0;
            const a1 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            const t2 = (a1 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
            last = g;
            g = f;
            f = e;
            e = (d + t1) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (t1 + t2) >>> 0;
        }
        [a, b, c, d, e, f, g, last].forEach((v, i) => {
            h[i] = (h[i] + v) >>> 0;
        });
    }
    return h.map((v) => v.toString(16).padStart(8, '0')).join('');
};

const HASHES = {md5, sha1, sha256};

/**
 * A digest as bytes.
 *
 * @param {string} name md5, sha1 or sha256
 * @param {Uint8Array} bytes
 * @returns {Uint8Array}
 */
export const digestBytes = (name, bytes) => hexToBytes(HASHES[name](bytes));

/**
 * HMAC (RFC 2104).
 *
 * @param {string} name md5, sha1 or sha256
 * @param {Uint8Array} key
 * @param {Uint8Array} message
 * @returns {Uint8Array}
 */
export const hmac = (name, key, message) => {
    const block = new Uint8Array(64);
    block.set(key.length > 64 ? digestBytes(name, key) : key);
    const inner = digestBytes(name, concatBytes([block.map((b) => b ^ 0x36), message]));
    return digestBytes(name, concatBytes([block.map((b) => b ^ 0x5c), inner]));
};

/**
 * PBKDF2 (RFC 8018).
 *
 * @param {string} name md5, sha1 or sha256
 * @param {Uint8Array} password
 * @param {Uint8Array} salt
 * @param {number} iterations
 * @param {number} length bytes of the key
 * @returns {Uint8Array}
 */
export const pbkdf2 = (name, password, salt, iterations, length) => {
    const parts = [];
    for (let block = 1, have = 0; have < length; block++) {
        let u = hmac(name, password, concatBytes([salt, new Uint8Array([0, 0, block >> 8, block & 255])]));
        const t = u.slice();
        for (let i = 1; i < iterations; i++) {
            u = hmac(name, password, u);
            for (let k = 0; k < t.length; k++) {
                t[k] ^= u[k];
            }
        }
        parts.push(t);
        have += t.length;
    }
    return concatBytes(parts).slice(0, length);
};
