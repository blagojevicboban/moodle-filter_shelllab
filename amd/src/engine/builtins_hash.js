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
 * md5sum, sha1sum, sha256sum and base64 of GNU coreutils 9.4.
 *
 * File contents of the engine are text: bytes that base64 -d produces and that are not UTF-8 become U+FFFD.
 *
 * @module     filter_shelllab/engine/builtins_hash
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {sha1, utf8} from './sha1';
import {md5, sha256} from './digest';
import {getopt, badOption, qc} from './common';
import {readAll, plainLines} from './builtins_text2';

const SUMS = {
    md5sum: {hash: md5, tag: 'MD5', length: 32},
    sha1sum: {hash: sha1, tag: 'SHA1', length: 40},
    sha256sum: {hash: sha256, tag: 'SHA256', length: 64},
};

/**
 * The file name and the expected digest of a line of a checksum list, or null.
 *
 * @param {Object} kind entry of SUMS
 * @param {string} line
 * @returns {{name: string, digest: string}|null}
 */
const parseSumLine = (kind, line) => {
    const tagged = /^\s*([A-Z0-9]+) \((.+)\) = ([0-9a-fA-F]+)$/.exec(line);
    if (tagged) {
        return tagged[1] === kind.tag && tagged[3].length === kind.length
            ? {name: tagged[2], digest: tagged[3].toLowerCase()} : null;
    }
    const plain = /^\s*([0-9a-fA-F]+) [ *](.+)$/.exec(line);
    return plain && plain[1].length === kind.length ? {name: plain[2], digest: plain[1].toLowerCase()} : null;
};

/**
 * "WARNING: 2 listed files could not be read" and its relatives.
 *
 * @param {Object} ctx
 * @param {string} cmd
 * @param {number} n
 * @param {string} one
 * @param {string} many
 */
const warning = (ctx, cmd, n, one, many) => {
    if (n > 0) {
        ctx.err(`${cmd}: WARNING: ${n} ${n === 1 ? one : many}\n`);
    }
};

/**
 * Verify the files listed in one checksum list (-c).
 *
 * @param {Object} ctx
 * @param {string} cmd
 * @param {Object} input entry of readAll
 * @param {Object} opts
 * @returns {number}
 */
const checkList = (ctx, cmd, input, opts) => {
    const kind = SUMS[cmd];
    const listName = input.stdin ? 'standard input' : input.name;
    const count = {proper: 0, improper: 0, unread: 0, failed: 0, ok: 0};
    plainLines(input.text).forEach((line, i) => {
        if (line.startsWith('#')) {
            return;
        }
        const entry = parseSumLine(kind, line);
        if (!entry) {
            count.improper++;
            if (opts.w) {
                ctx.err(`${cmd}: ${listName}: ${i + 1}: improperly formatted ${kind.tag} checksum line\n`);
            }
            return;
        }
        count.proper++;
        if (opts.m && !ctx.vfs.exists(entry.name, ctx.shell.cwd)) {
            return;
        }
        const file = readAll(ctx, [entry.name], (name, text) => `${cmd}: ${name}: ${text}\n`)[0];
        if (file.text === null) {
            count.unread++;
            if (!opts.s) {
                ctx.out(`${entry.name}: FAILED open or read\n`);
            }
            return;
        }
        const good = kind.hash(utf8(file.text)) === entry.digest;
        count[good ? 'ok' : 'failed']++;
        if (!opts.s && !(good && opts.q)) {
            ctx.out(`${entry.name}: ${good ? 'OK' : 'FAILED'}\n`);
        }
    });
    if (count.proper === 0) {
        ctx.err(`${cmd}: ${listName}: no properly formatted checksum lines found\n`);
        return 1;
    }
    const unverified = opts.m && count.ok === 0;
    if (!opts.s) {
        warning(ctx, cmd, count.improper, 'line is improperly formatted', 'lines are improperly formatted');
        warning(ctx, cmd, count.unread, 'listed file could not be read', 'listed files could not be read');
        warning(ctx, cmd, count.failed, 'computed checksum did NOT match', 'computed checksums did NOT match');
        if (unverified) {
            ctx.err(`${cmd}: ${listName}: no file was verified\n`);
        }
    }
    return count.failed || count.unread || unverified || (opts.S && count.improper) ? 1 : 0;
};

/**
 * The md5sum, sha1sum and sha256sum commands.
 *
 * @param {Object} ctx
 * @param {string} cmd
 * @returns {number}
 */
const checksum = (ctx, cmd) => {
    const {opts, operands, bad} = getopt(ctx.args, {
        flags: 'bctw',
        'long': {'--binary': 'b', '--check': 'c', '--text': 't', '--tag': 'T', '--quiet': 'q', '--status': 's',
            '--ignore-missing': 'm', '--strict': 'S', '--warn': 'w'},
    });
    if (bad) {
        ctx.err(badOption(cmd, bad));
        return 1;
    }
    const kind = SUMS[cmd];
    let code = 0;
    for (const input of readAll(ctx, operands, (name, text) => `${cmd}: ${name}: ${text}\n`)) {
        if (input.text === null) {
            code = 1;
        } else if (opts.c) {
            code = checkList(ctx, cmd, input, opts) || code;
        } else {
            const digest = kind.hash(utf8(input.text));
            ctx.out(opts.T ? `${kind.tag} (${input.name}) = ${digest}\n` : `${digest} ${opts.b ? '*' : ' '}${input.name}\n`);
        }
    }
    return code;
};

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Base64 of bytes without line breaks.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export const encodeBase64 = (bytes) => {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
        const chars = Math.min(bytes.length - i, 3) + 1;
        for (let j = 0; j < 4; j++) {
            out += j < chars ? ALPHABET[(n >> (18 - 6 * j)) & 63] : '=';
        }
    }
    return out;
};

/**
 * Bytes of base64 text without line breaks; ok is false where the input stops being valid.
 *
 * @param {string} text
 * @returns {{bytes: number[], ok: boolean}}
 */
export const decodeBase64 = (text) => {
    const bytes = [];
    for (let i = 0; i < text.length; i += 4) {
        const group = text.slice(i, i + 4);
        let n = 0;
        let used = 0;
        while (used < group.length && ALPHABET.includes(group[used])) {
            n |= ALPHABET.indexOf(group[used]) << (18 - 6 * used);
            used++;
        }
        for (let j = 0; j < used - 1; j++) {
            bytes.push((n >> (16 - 8 * j)) & 255);
        }
        const valid = used === 4 || (group.length === 4 && used >= 2 && /^=+$/.test(group.slice(used)));
        if (!valid) {
            return {bytes, ok: false};
        }
    }
    return {bytes, ok: true};
};

/**
 * The base64 command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const base64 = (ctx) => {
    const {opts, values, operands, bad} = getopt(ctx.args, {
        flags: 'di', withValue: 'w', 'long': {'--decode': 'd', '--ignore-garbage': 'i', '--wrap': 'w'},
    });
    if (bad) {
        ctx.err(badOption('base64', bad));
        return 1;
    }
    if (operands.length > 1) {
        ctx.err(`base64: extra operand ${qc(operands[1])}\nTry 'base64 --help' for more information.\n`);
        return 1;
    }
    const wrap = values.w ? values.w[values.w.length - 1] : '76';
    if (!/^\d+$/.test(wrap)) {
        ctx.err(`base64: invalid wrap size: ${qc(wrap)}\n`);
        return 1;
    }
    const input = readAll(ctx, operands, (name, text) => `base64: ${name}: ${text}\n`)[0];
    if (input.text === null) {
        return 1;
    }
    if (opts.d) {
        const text = input.text.replace(opts.i ? /[^A-Za-z0-9+/=]/g : /\n/g, '');
        const {bytes, ok} = decodeBase64(text);
        ctx.out(new TextDecoder().decode(new Uint8Array(bytes)));
        if (!ok) {
            ctx.err('base64: invalid input\n');
            return 1;
        }
        return 0;
    }
    const encoded = encodeBase64(utf8(input.text));
    const width = Number(wrap);
    if (width === 0) {
        ctx.out(encoded);
        return 0;
    }
    let out = '';
    for (let i = 0; i < encoded.length; i += width) {
        out += encoded.slice(i, i + width) + '\n';
    }
    ctx.out(out);
    return 0;
};

export const hashCommands = {
    md5sum: (ctx) => checksum(ctx, 'md5sum'),
    sha1sum: (ctx) => checksum(ctx, 'sha1sum'),
    sha256sum: (ctx) => checksum(ctx, 'sha256sum'),
    base64,
};
