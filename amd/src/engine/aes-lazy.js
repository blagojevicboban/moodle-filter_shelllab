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
 * Synchronous AES (FIPS 197) in CBC mode with PKCS#7 padding, for openssl enc (Web Crypto is asynchronous).
 * It is written to be small, not to resist timing attacks: the keys of the lab protect nothing.
 *
 * @module     filter_shelllab/engine/aes-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {concatBytes} from './sha1-lazy';

const xtime = (a) => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 255;

const multiply = (a, b) => {
    let product = 0;
    for (let x = a, y = b; y; y >>= 1, x = xtime(x)) {
        if (y & 1) {
            product ^= x;
        }
    }
    return product;
};

/**
 * The S-box and its inverse, built from the powers of the generator 3.
 *
 * @returns {{box: Uint8Array, back: Uint8Array}}
 */
const buildBoxes = () => {
    const exp = new Uint8Array(255);
    const log = new Uint8Array(256);
    for (let i = 0, x = 1; i < 255; i++, x ^= xtime(x)) {
        exp[i] = x;
        log[x] = i;
    }
    const box = new Uint8Array(256);
    const back = new Uint8Array(256);
    for (let a = 0; a < 256; a++) {
        const inverse = a ? exp[(255 - log[a]) % 255] : 0;
        let s = inverse ^ 0x63;
        for (let k = 1; k < 5; k++) {
            s ^= ((inverse << k) | (inverse >> (8 - k))) & 255;
        }
        box[a] = s;
        back[s] = a;
    }
    return {box, back};
};

const {box: SBOX, back: INVERSE} = buildBoxes();

/**
 * The round keys of a key of 16, 24 or 32 bytes.
 *
 * @param {Uint8Array} key
 * @returns {{words: Uint8Array, rounds: number}}
 */
const expand = (key) => {
    const nk = key.length / 4;
    const rounds = nk + 6;
    const words = new Uint8Array(16 * (rounds + 1));
    words.set(key);
    for (let i = nk, rcon = 1; i < 4 * (rounds + 1); i++) {
        let t = Array.from(words.subarray(4 * i - 4, 4 * i));
        if (i % nk === 0) {
            t = [SBOX[t[1]] ^ rcon, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]];
            rcon = xtime(rcon);
        } else if (nk > 6 && i % nk === 4) {
            t = t.map((b) => SBOX[b]);
        }
        for (let k = 0; k < 4; k++) {
            words[4 * i + k] = words[4 * (i - nk) + k] ^ t[k];
        }
    }
    return {words, rounds};
};

const xorBytes = (a, b) => a.map((v, i) => v ^ b[i]);

const addKey = (state, words, round) => {
    for (let i = 0; i < 16; i++) {
        state[i] ^= words[16 * round + i];
    }
};

// Substitute every byte and rotate row r of the state (stored by columns) by r places.
const shift = (state, box, direction) => {
    const old = state.slice();
    for (let i = 0; i < 16; i++) {
        state[i] = box[old[(i + direction * 4 * (i % 4) + 16) % 16]];
    }
};

const mix = (state, matrix) => {
    for (let c = 0; c < 16; c += 4) {
        const col = state.slice(c, c + 4);
        for (let r = 0; r < 4; r++) {
            let v = 0;
            for (let k = 0; k < 4; k++) {
                v ^= multiply(col[k], matrix[(k - r + 4) % 4]);
            }
            state[c + r] = v;
        }
    }
};

const encryptBlock = (schedule, block) => {
    const state = block.slice();
    addKey(state, schedule.words, 0);
    for (let round = 1; round <= schedule.rounds; round++) {
        shift(state, SBOX, 1);
        if (round < schedule.rounds) {
            mix(state, [2, 3, 1, 1]);
        }
        addKey(state, schedule.words, round);
    }
    return state;
};

const decryptBlock = (schedule, block) => {
    const state = block.slice();
    addKey(state, schedule.words, schedule.rounds);
    for (let round = schedule.rounds - 1; round >= 0; round--) {
        shift(state, INVERSE, -1);
        addKey(state, schedule.words, round);
        if (round > 0) {
            mix(state, [14, 11, 13, 9]);
        }
    }
    return state;
};

/**
 * The block cipher of a key, for other modes.
 *
 * @param {Uint8Array} key 16, 24 or 32 bytes
 * @returns {Function} (block of 16 bytes) => encrypted block
 */
export const encryptBlockWith = (key) => {
    const schedule = expand(key);
    return (block) => encryptBlock(schedule, new Uint8Array(block));
};

export const decryptBlockWith = (key) => {
    const schedule = expand(key);
    return (block) => decryptBlock(schedule, new Uint8Array(block));
};

/**
 * Encrypt with CBC and PKCS#7 padding.
 *
 * @param {Uint8Array} key 16, 24 or 32 bytes
 * @param {Uint8Array} iv 16 bytes
 * @param {Uint8Array} data
 * @returns {Uint8Array}
 */
export const encryptCbc = (key, iv, data) => {
    const schedule = expand(key);
    const pad = 16 - (data.length % 16);
    const input = concatBytes([data, new Uint8Array(pad).fill(pad)]);
    const out = new Uint8Array(input.length);
    let previous = iv;
    for (let at = 0; at < input.length; at += 16) {
        previous = encryptBlock(schedule, xorBytes(input.slice(at, at + 16), previous));
        out.set(previous, at);
    }
    return out;
};

/**
 * Decrypt CBC; ok is false for a wrong length or wrong padding, and the data then stops before the last block.
 *
 * @param {Uint8Array} key 16, 24 or 32 bytes
 * @param {Uint8Array} iv 16 bytes
 * @param {Uint8Array} data
 * @returns {{data: Uint8Array, ok: boolean}}
 */
export const decryptCbc = (key, iv, data) => {
    const schedule = expand(key);
    const whole = data.length - (data.length % 16);
    const out = new Uint8Array(whole);
    let previous = iv;
    for (let at = 0; at < whole; at += 16) {
        const block = data.slice(at, at + 16);
        out.set(xorBytes(decryptBlock(schedule, block), previous), at);
        previous = block;
    }
    const pad = out[whole - 1];
    const ok = whole === data.length && whole > 0 && pad >= 1 && pad <= 16 &&
        out.subarray(whole - pad).every((b) => b === pad);
    return {data: out.slice(0, ok ? whole - pad : Math.max(whole - 16, 0)), ok};
};
