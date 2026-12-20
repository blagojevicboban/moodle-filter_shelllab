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
 * Ed25519 signatures (RFC 8032) and X25519 key agreement (RFC 7748) with BigInt, for gpg. They do not resist timing
 * attacks: the keys of the lab protect nothing.
 *
 * @module     filter_shelllab/engine/ecc-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {concatBytes} from './sha1-lazy';
import {sha512Bytes} from './sha512-lazy';

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const P = (ONE << BigInt(255)) - BigInt(19);
const ORDER = (ONE << BigInt(252)) + BigInt('27742317777372353535851937790883648493');

const mod = (a, m = P) => {
    const r = a % m;
    return r < ZERO ? r + m : r;
};

const power = (base, exponent) => {
    let result = ONE;
    let b = mod(base);
    for (let e = exponent; e > ZERO; e >>= ONE) {
        if (e & ONE) {
            result = result * b % P;
        }
        b = b * b % P;
    }
    return result;
};

const invert = (a) => power(a, P - TWO);

const D = mod(-BigInt(121665) * invert(BigInt(121666)));
const ROOT = power(TWO, (P - ONE) / BigInt(4));

/**
 * The number of little-endian bytes.
 *
 * @param {Uint8Array} bytes
 * @returns {BigInt}
 */
const little = (bytes) => bytes.reduceRight((n, b) => (n << BigInt(8)) | BigInt(b), ZERO);

const bytes32 = (n) => {
    const out = new Uint8Array(32);
    for (let i = 0, v = n; i < 32; i++, v >>= BigInt(8)) {
        out[i] = Number(v & BigInt(255));
    }
    return out;
};

// The x of a point from y and the parity of x, or null when there is none.
const recoverX = (y, odd) => {
    const square = mod((y * y - ONE) * invert(D * y * y + ONE));
    let x = power(square, (P + BigInt(3)) / BigInt(8));
    if (mod(x * x - square) !== ZERO) {
        x = mod(x * ROOT);
    }
    if (mod(x * x - square) !== ZERO) {
        return null;
    }
    return (x & ONE) === odd ? x : mod(-x);
};

// Points in extended coordinates [X, Y, Z, T].
const affine = (x, y) => [x, y, ONE, mod(x * y)];

const BASE = (() => {
    const y = mod(BigInt(4) * invert(BigInt(5)));
    return affine(recoverX(y, ZERO), y);
})();

const add = (p, q) => {
    const a = mod((p[1] - p[0]) * (q[1] - q[0]));
    const b = mod((p[1] + p[0]) * (q[1] + q[0]));
    const c = mod(TWO * p[3] * q[3] * D);
    const d = mod(TWO * p[2] * q[2]);
    const [e, f, g, h] = [b - a, d - c, d + c, b + a];
    return [mod(e * f), mod(g * h), mod(f * g), mod(e * h)];
};

const times = (point, scalar) => {
    let result = [ZERO, ONE, ONE, ZERO];
    let doubled = point;
    for (let n = scalar; n > ZERO; n >>= ONE) {
        if (n & ONE) {
            result = add(result, doubled);
        }
        doubled = add(doubled, doubled);
    }
    return result;
};

const encodePoint = (p) => {
    const inverse = invert(p[2]);
    const x = mod(p[0] * inverse);
    const y = mod(p[1] * inverse);
    return bytes32(y | ((x & ONE) << BigInt(255)));
};

const decodePoint = (bytes) => {
    const n = little(bytes);
    const y = n & ((ONE << BigInt(255)) - ONE);
    const x = y < P ? recoverX(y, n >> BigInt(255)) : null;
    return x === null ? null : affine(x, y);
};

const clamp = (bytes) => {
    const out = bytes.slice(0, 32);
    out[0] &= 248;
    out[31] = (out[31] & 127) | 64;
    return out;
};

const expanded = (seed) => {
    const h = sha512Bytes(seed);
    return {scalar: little(clamp(h)), prefix: h.slice(32)};
};

/**
 * The public key of a seed of 32 bytes.
 *
 * @param {Uint8Array} seed
 * @returns {Uint8Array}
 */
export const edPublic = (seed) => encodePoint(times(BASE, expanded(seed).scalar));

const hashScalar = (...parts) => mod(little(sha512Bytes(concatBytes(parts))), ORDER);

/**
 * The signature of a message.
 *
 * @param {Uint8Array} seed
 * @param {Uint8Array} message
 * @returns {Uint8Array} 64 bytes
 */
export const edSign = (seed, message) => {
    const {scalar, prefix} = expanded(seed);
    const publicKey = encodePoint(times(BASE, scalar));
    const r = hashScalar(prefix, message);
    const first = encodePoint(times(BASE, r));
    const s = mod(r + hashScalar(first, publicKey, message) * scalar, ORDER);
    return concatBytes([first, bytes32(s)]);
};

/**
 * Is the signature the one of the message?
 *
 * @param {Uint8Array} publicKey 32 bytes
 * @param {Uint8Array} message
 * @param {Uint8Array} signature 64 bytes
 * @returns {boolean}
 */
export const edVerify = (publicKey, message, signature) => {
    const a = decodePoint(publicKey);
    const r = decodePoint(signature.slice(0, 32));
    const s = little(signature.slice(32));
    if (!a || !r || s >= ORDER) {
        return false;
    }
    const h = hashScalar(signature.slice(0, 32), publicKey, message);
    const left = encodePoint(times(BASE, s));
    const right = encodePoint(add(r, times(a, h)));
    return left.every((b, i) => b === right[i]);
};

/**
 * X25519 of a secret scalar and a point (the base point without one).
 *
 * @param {Uint8Array} secret 32 bytes
 * @param {Uint8Array} [point] 32 bytes
 * @returns {Uint8Array}
 */
export const x25519 = (secret, point = bytes32(BigInt(9))) => {
    const k = little(clamp(secret));
    const u = little(point) & ((ONE << BigInt(255)) - ONE);
    let [x2, z2, x3, z3] = [ONE, ZERO, u, ONE];
    let swapped = ZERO;
    for (let t = 254; t >= 0; t--) {
        const bit = (k >> BigInt(t)) & ONE;
        if (swapped !== bit) {
            [x2, x3, z2, z3] = [x3, x2, z3, z2];
        }
        swapped = bit;
        const a = x2 + z2;
        const aa = mod(a * a);
        const b = x2 - z2;
        const bb = mod(b * b);
        const e = aa - bb;
        const da = mod((x3 - z3) * a);
        const cb = mod((x3 + z3) * b);
        x3 = mod((da + cb) * (da + cb));
        z3 = mod(u * mod((da - cb) * (da - cb)));
        x2 = mod(aa * bb);
        z2 = mod(e * (aa + BigInt(121665) * e));
    }
    if (swapped === ONE) {
        [x2, z2] = [x3, z3];
    }
    return bytes32(mod(x2 * invert(z2)));
};
