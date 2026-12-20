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
 * Synchronous SHA-1 and UTF-8 helpers for Git object ids.
 *
 * Git object ids must be computed synchronously inside a command, so the asynchronous Web Crypto API cannot be used.
 *
 * @module     filter_shelllab/engine/sha1-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

/*
 * File contents of the engine are text. A byte that is not part of valid UTF-8 (encrypted data, signatures) is kept as
 * the lone surrogate U+DC80 to U+DCFF, so that it survives pipes and files.
 */
const ESCAPED = /([\udc80-\udcff])/u;

/**
 * UTF-8 bytes of a string; escaped bytes are themselves.
 *
 * @param {string} text
 * @returns {Uint8Array}
 */
export const utf8 = (text) => {
    const encoder = new TextEncoder();
    if (!ESCAPED.test(text)) {
        return encoder.encode(text);
    }
    return concatBytes(text.split(ESCAPED).map((p, i) => (i % 2 ? new Uint8Array([p.charCodeAt(0) & 255]) : encoder.encode(p))));
};

/**
 * The length of the valid UTF-8 sequence that starts at a position, or 0.
 *
 * @param {Uint8Array} b
 * @param {number} i
 * @returns {number}
 */
const sequence = (b, i) => {
    const c = b[i];
    if (c < 0x80) {
        return 1;
    }
    if (c < 0xc2 || c > 0xf4) {
        return 0;
    }
    const n = 2 + (c >= 0xe0) + (c >= 0xf0);
    // The second byte of some sequences has a narrower range (overlong forms, surrogates, above U+10FFFF).
    const low = {'224': 0xa0, '240': 0x90}[c] || 0x80;
    const high = {'237': 0x9f, '244': 0x8f}[c] || 0xbf;
    if (!(b[i + 1] >= low && b[i + 1] <= high)) {
        return 0;
    }
    for (let k = 2; k < n; k++) {
        if ((b[i + k] & 0xc0) !== 0x80) {
            return 0;
        }
    }
    return n;
};

/**
 * Text of bytes, the reverse of utf8().
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export const bytesToText = (bytes) => {
    const decoder = new TextDecoder('utf-8', {ignoreBOM: true});
    let out = '';
    let from = 0;
    let i = 0;
    while (i < bytes.length) {
        const n = sequence(bytes, i);
        if (n) {
            i += n;
            continue;
        }
        out += decoder.decode(bytes.subarray(from, i)) + String.fromCharCode(0xdc00 + bytes[i]);
        from = ++i;
    }
    return out + decoder.decode(bytes.subarray(from));
};

/**
 * Join byte arrays.
 *
 * @param {Uint8Array[]} parts
 * @returns {Uint8Array}
 */
export const concatBytes = (parts) => {
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out;
};

/**
 * Bytes of a hexadecimal string.
 *
 * @param {string} hex
 * @returns {Uint8Array}
 */
export const hexToBytes = (hex) => {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) {
        out[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return out;
};

const rotl = (x, n) => (x << n) | (x >>> (32 - n));

/**
 * SHA-1 of bytes, as 40 lowercase hexadecimal digits.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export const sha1 = (bytes) => {
    const bitLength = bytes.length * 8;
    const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000));
    view.setUint32(padded.length - 4, bitLength >>> 0);
    let h0 = 0x67452301;
    let h1 = 0xefcdab89;
    let h2 = 0x98badcfe;
    let h3 = 0x10325476;
    let h4 = 0xc3d2e1f0;
    const w = new Uint32Array(80);
    for (let block = 0; block < padded.length; block += 64) {
        for (let i = 0; i < 16; i++) {
            w[i] = view.getUint32(block + i * 4);
        }
        for (let i = 16; i < 80; i++) {
            w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
        }
        let a = h0;
        let b = h1;
        let c = h2;
        let d = h3;
        let e = h4;
        for (let i = 0; i < 80; i++) {
            let f;
            let k;
            if (i < 20) {
                f = (b & c) | (~b & d);
                k = 0x5a827999;
            } else if (i < 40) {
                f = b ^ c ^ d;
                k = 0x6ed9eba1;
            } else if (i < 60) {
                f = (b & c) | (b & d) | (c & d);
                k = 0x8f1bbcdc;
            } else {
                f = b ^ c ^ d;
                k = 0xca62c1d6;
            }
            const t = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
            e = d;
            d = c;
            c = rotl(b, 30) >>> 0;
            b = a;
            a = t;
        }
        h0 = (h0 + a) >>> 0;
        h1 = (h1 + b) >>> 0;
        h2 = (h2 + c) >>> 0;
        h3 = (h3 + d) >>> 0;
        h4 = (h4 + e) >>> 0;
    }
    return [h0, h1, h2, h3, h4].map((h) => h.toString(16).padStart(8, '0')).join('');
};

/**
 * Git object id: SHA-1 of "<type> <length>\0<body>".
 *
 * @param {string} type blob, tree or commit
 * @param {Uint8Array} body
 * @returns {string}
 */
export const gitObjectId = (type, body) => sha1(concatBytes([utf8(`${type} ${body.length}\0`), body]));
