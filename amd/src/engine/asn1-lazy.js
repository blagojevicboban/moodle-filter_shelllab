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
 * The part of DER and PEM that keys and certificates of the openssl command need.
 *
 * @module     filter_shelllab/engine/asn1-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {concatBytes, hexToBytes, utf8} from './sha1-lazy';
import {encodeBase64, decodeBase64} from './builtins_hash-lazy';

export const TAG = {
    BOOLEAN: 0x01, INTEGER: 0x02, BITS: 0x03, OCTETS: 0x04, NULL: 0x05, OID: 0x06, UTF8: 0x0c, SEQUENCE: 0x30,
    SET: 0x31, PRINTABLE: 0x13, IA5: 0x16, UTCTIME: 0x17, TIME: 0x18,
};

/**
 * One element.
 *
 * @param {number} tag
 * @param {...Uint8Array} parts the content
 * @returns {Uint8Array}
 */
export const tlv = (tag, ...parts) => {
    const body = concatBytes(parts);
    const length = [];
    for (let n = body.length; n > 0; n = Math.floor(n / 256)) {
        length.unshift(n % 256);
    }
    const head = body.length < 128 ? [tag, body.length] : [tag, 0x80 | length.length, ...length];
    return concatBytes([new Uint8Array(head), body]);
};

export const seq = (...parts) => tlv(TAG.SEQUENCE, ...parts);

export const set = (...parts) => tlv(TAG.SET, ...parts);

export const nul = () => tlv(TAG.NULL);

export const octets = (bytes) => tlv(TAG.OCTETS, bytes);

export const bits = (bytes) => tlv(TAG.BITS, new Uint8Array([0]), bytes);

export const text = (tag, value) => tlv(tag, utf8(value));

/**
 * Bytes of a non-negative number.
 *
 * @param {BigInt} n
 * @returns {Uint8Array}
 */
export const bigBytes = (n) => {
    const hex = n.toString(16);
    return hexToBytes(hex.length % 2 ? `0${hex}` : hex);
};

/**
 * The number of bytes.
 *
 * @param {Uint8Array} bytes
 * @returns {BigInt}
 */
export const toBig = (bytes) => BigInt('0x0' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''));

export const integer = (value) => {
    const bytes = bigBytes(BigInt(value));
    return tlv(TAG.INTEGER, new Uint8Array(bytes[0] & 0x80 ? [0] : []), bytes);
};

export const oid = (dotted) => {
    const [a, b, ...rest] = dotted.split('.').map(Number);
    const out = [];
    for (const n of [40 * a + b, ...rest]) {
        const group = [n % 128];
        for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) {
            group.unshift(0x80 | (v % 128));
        }
        out.push(...group);
    }
    return tlv(TAG.OID, new Uint8Array(out));
};

/**
 * The dotted form of the content of an object identifier.
 *
 * @param {Uint8Array} body
 * @returns {string}
 */
export const oidText = (body) => {
    const numbers = [];
    let v = 0;
    for (const b of body) {
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) {
            numbers.push(v);
            v = 0;
        }
    }
    const first = Math.min(Math.floor(numbers[0] / 40), 2);
    return [first, numbers[0] - 40 * first, ...numbers.slice(1)].join('.');
};

/**
 * Parse one element; constructed elements have children. Throws when the bytes are not DER.
 *
 * @param {Uint8Array} bytes
 * @returns {{tag: number, body: Uint8Array, raw: Uint8Array, children: Object[]}}
 */
export const parse = (bytes) => {
    let length = bytes[1];
    let at = 2;
    if (length & 0x80) {
        const count = length & 0x7f;
        length = 0;
        for (let i = 0; i < count; i++) {
            length = length * 256 + bytes[at++];
        }
    }
    if (bytes.length < 2 || !(at + length <= bytes.length)) {
        throw new Error('asn1');
    }
    const body = bytes.subarray(at, at + length);
    const node = {tag: bytes[0], body, raw: bytes.subarray(0, at + length), children: []};
    if (node.tag & 0x20) {
        for (let from = 0; from < body.length;) {
            const child = parse(body.subarray(from));
            node.children.push(child);
            from += child.raw.length;
        }
    }
    return node;
};

/**
 * A PEM block.
 *
 * @param {string} label
 * @param {Uint8Array} der
 * @returns {string}
 */
export const pem = (label, der) => {
    const lines = encodeBase64(der).match(/.{1,64}/g) || [];
    return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
};

/**
 * The PEM blocks of a text.
 *
 * @param {string} source
 * @returns {{label: string, der: Uint8Array}[]}
 */
export const pemBlocks = (source) => {
    const re = /-----BEGIN ([A-Z0-9 ]+)-----\r?\n([A-Za-z0-9+/=\s]*?)-----END \1-----/g;
    return Array.from(source.matchAll(re), (m) => ({
        label: m[1], der: new Uint8Array(decodeBase64(m[2].replace(/\s/g, '')).bytes),
    }));
};
