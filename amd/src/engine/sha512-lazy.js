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
 * Synchronous SHA-512, for the Ed25519 signatures of gpg. A 64-bit word is a pair of 32-bit words.
 *
 * @module     filter_shelllab/engine/sha512-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

const K = [
    0x428a2f98, 0xd728ae22, 0x71374491, 0x23ef65cd, 0xb5c0fbcf, 0xec4d3b2f, 0xe9b5dba5, 0x8189dbbc,
    0x3956c25b, 0xf348b538, 0x59f111f1, 0xb605d019, 0x923f82a4, 0xaf194f9b, 0xab1c5ed5, 0xda6d8118,
    0xd807aa98, 0xa3030242, 0x12835b01, 0x45706fbe, 0x243185be, 0x4ee4b28c, 0x550c7dc3, 0xd5ffb4e2,
    0x72be5d74, 0xf27b896f, 0x80deb1fe, 0x3b1696b1, 0x9bdc06a7, 0x25c71235, 0xc19bf174, 0xcf692694,
    0xe49b69c1, 0x9ef14ad2, 0xefbe4786, 0x384f25e3, 0x0fc19dc6, 0x8b8cd5b5, 0x240ca1cc, 0x77ac9c65,
    0x2de92c6f, 0x592b0275, 0x4a7484aa, 0x6ea6e483, 0x5cb0a9dc, 0xbd41fbd4, 0x76f988da, 0x831153b5,
    0x983e5152, 0xee66dfab, 0xa831c66d, 0x2db43210, 0xb00327c8, 0x98fb213f, 0xbf597fc7, 0xbeef0ee4,
    0xc6e00bf3, 0x3da88fc2, 0xd5a79147, 0x930aa725, 0x06ca6351, 0xe003826f, 0x14292967, 0x0a0e6e70,
    0x27b70a85, 0x46d22ffc, 0x2e1b2138, 0x5c26c926, 0x4d2c6dfc, 0x5ac42aed, 0x53380d13, 0x9d95b3df,
    0x650a7354, 0x8baf63de, 0x766a0abb, 0x3c77b2a8, 0x81c2c92e, 0x47edaee6, 0x92722c85, 0x1482353b,
    0xa2bfe8a1, 0x4cf10364, 0xa81a664b, 0xbc423001, 0xc24b8b70, 0xd0f89791, 0xc76c51a3, 0x0654be30,
    0xd192e819, 0xd6ef5218, 0xd6990624, 0x5565a910, 0xf40e3585, 0x5771202a, 0x106aa070, 0x32bbd1b8,
    0x19a4c116, 0xb8d2d0c8, 0x1e376c08, 0x5141ab53, 0x2748774c, 0xdf8eeb99, 0x34b0bcb5, 0xe19b48a8,
    0x391c0cb3, 0xc5c95a63, 0x4ed8aa4a, 0xe3418acb, 0x5b9cca4f, 0x7763e373, 0x682e6ff3, 0xd6b2b8a3,
    0x748f82ee, 0x5defb2fc, 0x78a5636f, 0x43172f60, 0x84c87814, 0xa1f0ab72, 0x8cc70208, 0x1a6439ec,
    0x90befffa, 0x23631e28, 0xa4506ceb, 0xde82bde9, 0xbef9a3f7, 0xb2c67915, 0xc67178f2, 0xe372532b,
    0xca273ece, 0xea26619c, 0xd186b8c7, 0x21c0c207, 0xeada7dd6, 0xcde0eb1e, 0xf57d4f7f, 0xee6ed178,
    0x06f067aa, 0x72176fba, 0x0a637dc5, 0xa2c898a6, 0x113f9804, 0xbef90dae, 0x1b710b35, 0x131c471b,
    0x28db77f5, 0x23047d84, 0x32caab7b, 0x40c72493, 0x3c9ebe0a, 0x15c9bebc, 0x431d67c4, 0x9c100d4c,
    0x4cc5d4be, 0xcb3e42b6, 0x597f299c, 0xfc657e2a, 0x5fcb6fab, 0x3ad6faec, 0x6c44198c, 0x4a475817,
];

const START = [
    0x6a09e667, 0xf3bcc908, 0xbb67ae85, 0x84caa73b, 0x3c6ef372, 0xfe94f82b, 0xa54ff53a, 0x5f1d36f1,
    0x510e527f, 0xade682d1, 0x9b05688c, 0x2b3e6c1f, 0x1f83d9ab, 0xfb41bd6b, 0x5be0cd19, 0x137e2179,
];

// Right rotation (n < 32) or the two halves swapped first (n > 32) of the pair (high, low).
const rotate = (h, l, n) => {
    const [a, b] = n < 32 ? [h, l] : [l, h];
    const s = n % 32;
    return [(a >>> s) | (b << (32 - s)), (b >>> s) | (a << (32 - s))];
};

const shiftRight = (h, l, n) => [h >>> n, (l >>> n) | (h << (32 - n))];

const mix = (h, l, first, second, third, shifted) => {
    const a = rotate(h, l, first);
    const b = rotate(h, l, second);
    const c = shifted ? shiftRight(h, l, third) : rotate(h, l, third);
    return [a[0] ^ b[0] ^ c[0], a[1] ^ b[1] ^ c[1]];
};

const add = (...pairs) => {
    let low = 0;
    let high = 0;
    for (const [h, l] of pairs) {
        low += l >>> 0;
        high += h >>> 0;
    }
    return [(high + Math.floor(low / 0x100000000)) >>> 0, low >>> 0];
};

const padded = (bytes) => {
    const size = Math.ceil((bytes.length + 17) / 128) * 128;
    const data = new Uint8Array(size);
    data.set(bytes);
    data[bytes.length] = 0x80;
    const view = new DataView(data.buffer);
    view.setUint32(size - 8, Math.floor(bytes.length / 0x20000000));
    view.setUint32(size - 4, (bytes.length * 8) >>> 0);
    return view;
};

const schedule = (view, block) => {
    const w = [];
    for (let i = 0; i < 80; i++) {
        if (i < 16) {
            w.push([view.getUint32(block + 8 * i), view.getUint32(block + 8 * i + 4)]);
            continue;
        }
        const s0 = mix(w[i - 15][0], w[i - 15][1], 1, 8, 7, true);
        const s1 = mix(w[i - 2][0], w[i - 2][1], 19, 61, 6, true);
        w.push(add(w[i - 16], s0, w[i - 7], s1));
    }
    return w;
};

const compress = (state, w) => {
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 80; i++) {
        const s1 = mix(e[0], e[1], 14, 18, 41, false);
        const choose = [(e[0] & f[0]) ^ (~e[0] & g[0]), (e[1] & f[1]) ^ (~e[1] & g[1])];
        const one = add(h, s1, choose, [K[2 * i], K[2 * i + 1]], w[i]);
        const s0 = mix(a[0], a[1], 28, 34, 39, false);
        const majority = [(a[0] & b[0]) ^ (a[0] & c[0]) ^ (b[0] & c[0]), (a[1] & b[1]) ^ (a[1] & c[1]) ^ (b[1] & c[1])];
        [h, g, f, e, d, c, b, a] = [g, f, e, add(d, one), c, b, a, add(one, s0, majority)];
    }
    return [a, b, c, d, e, f, g, h].map((v, i) => add(state[i], v));
};

/**
 * SHA-512 of bytes.
 *
 * @param {Uint8Array} bytes
 * @returns {Uint8Array} 64 bytes
 */
export const sha512Bytes = (bytes) => {
    const view = padded(bytes);
    let state = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [START[2 * i], START[2 * i + 1]]);
    for (let block = 0; block < view.byteLength; block += 128) {
        state = compress(state, schedule(view, block));
    }
    const out = new DataView(new ArrayBuffer(64));
    state.forEach(([h, l], i) => {
        out.setUint32(8 * i, h);
        out.setUint32(8 * i + 4, l);
    });
    return new Uint8Array(out.buffer);
};
