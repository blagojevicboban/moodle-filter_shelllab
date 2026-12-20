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
 * The openssl command (3.0.13): version, dgst, enc, base64, rand and the commands of openssl_pki.
 *
 * @module     filter_shelllab/engine/builtins_openssl-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {utf8, bytesToText, concatBytes, hexToBytes} from './sha1-lazy';
import {digestBytes, hmac, pbkdf2} from './digest-lazy';
import {encryptCbc, decryptCbc} from './aes-lazy';
import {encodeBase64, decodeBase64} from './builtins_hash-lazy';
import {Failure, options, passArgument, askSecret, newSecret, privateKey, drive} from './openssl_io-lazy';
import {randomBytes, findPublic, sign, verify} from './rsa-lazy';
import {pkiCommands} from './openssl_pki-lazy';
import {sClient} from './openssl_client-lazy';

const VERSION = 'OpenSSL 3.0.13 30 Jan 2024 (Library: OpenSSL 3.0.13 30 Jan 2024)\n';
const HASHES = ['md5', 'sha1', 'sha256'];
const CIPHERS = {'aes-128-cbc': 16, 'aes-192-cbc': 24, 'aes-256-cbc': 32};
const MAGIC = 'Salted__';

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const wrapped = (bytes) => (encodeBase64(bytes).match(/.{1,64}/g) || []).map((l) => `${l}\n`).join('');

const unwrapped = (text) => {
    const decoded = decodeBase64(text.replace(/\s/g, ''));
    return new Uint8Array(decoded.ok ? decoded.bytes : []);
};

const missingFile = (path, reason) => `${path}: ${reason}\n`;

/**
 * The line of one digest.
 *
 * @param {Object} o options
 * @param {string} hash
 * @param {string} name of the input
 * @param {Uint8Array} result digest or signature
 * @returns {string}
 */
const digestLine = (o, hash, name, result) => {
    if (o.r) {
        return `${toHex(result)} *${name}\n`;
    }
    let label = hash.toUpperCase();
    if (o.sign !== undefined) {
        label = `RSA-${label}`;
    } else if (o.hmac !== undefined) {
        label = `HMAC-${hash === 'sha256' ? 'SHA2-256' : label}`;
    }
    return `${label}(${name})= ${toHex(result)}\n`;
};

/**
 * Check a signature (dgst -verify).
 *
 * @param {Object} io
 * @param {Object} o
 * @param {string} hash
 * @param {Uint8Array} data
 * @returns {number}
 */
const checkSignature = (io, o, hash, data) => {
    const key = findPublic(io.read(o.verify));
    if (!key) {
        throw new Failure(`Could not read public key from ${o.verify}\n`);
    }
    if (o.signature === undefined) {
        throw new Failure('No signature to verify: use the -signature option\n');
    }
    const signature = utf8(io.read(o.signature, (p, reason) => `Error opening signature file ${p}\n${reason}\n`));
    const good = verify(key, hash, data, signature);
    io.out(good ? 'Verified OK\n' : 'Verification failure\n');
    return good ? 0 : 1;
};

/**
 * The dgst command and its aliases md5, sha1 and sha256.
 *
 * @param {Object} io
 * @param {string[]} args
 * @param {string} [fixed] hash named by the command
 * @returns {number} exit status
 */
function* dgst(io, args, fixed) {
    const {o, operands} = options('dgst', args, `r hex binary ${HASHES.join(' ')}`, 'hmac sign verify signature out passin');
    const hash = fixed || HASHES.find((h) => o[h]) || 'sha256';
    const key = o.sign === undefined ? null : yield* privateKey(io, o.sign, o.passin);
    const binary = o.binary || (key !== null && !o.hex);
    let out = '';
    let status = 0;
    for (const path of operands.length ? operands : [undefined]) {
        let data;
        try {
            data = utf8(io.read(path, missingFile));
        } catch (e) {
            if (!(e instanceof Failure)) {
                throw e;
            }
            io.err(e.message);
            status = 1;
            continue;
        }
        if (o.verify !== undefined) {
            return checkSignature(io, o, hash, data);
        }
        let result;
        if (key) {
            result = sign(key, hash, data);
        } else {
            result = o.hmac === undefined ? digestBytes(hash, data) : hmac(hash, utf8(o.hmac), data);
        }
        out += binary ? bytesToText(result) : digestLine(o, hash, path === undefined ? 'stdin' : path, result);
    }
    if (out !== '' || status === 0) {
        io.write(o.out, out);
    }
    return status;
}

/**
 * The bytes of a -K, -iv or -S value, padded with zeros as OpenSSL does.
 *
 * @param {Object} io
 * @param {string} value
 * @param {number} length
 * @returns {Uint8Array}
 */
const hexOption = (io, value, length) => {
    if (!/^[0-9a-fA-F]*$/.test(value)) {
        throw new Failure('non-hex digit\ninvalid hex value\n');
    }
    if (value.length > 2 * length) {
        io.err('hex string is too long, ignoring excess\n');
    } else if (value.length < 2 * length) {
        io.err('hex string is too short, padding with zero bytes to length\n');
    }
    return hexToBytes(value.padEnd(2 * length, '0').slice(0, 2 * length));
};

const iterations = (value) => {
    if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 100000) {
        throw new Failure(`enc: ShellLab takes 1 to 100000 iterations, not ${value}\n`);
    }
    return Number(value);
};

/**
 * Key and IV from a password: PBKDF2 with -pbkdf2 or -iter, else the old EVP_BytesToKey.
 *
 * @param {Object} io
 * @param {Object} o
 * @param {string} password
 * @param {Uint8Array} salt
 * @param {number} length of the key
 * @returns {Uint8Array} key followed by IV
 */
const deriveKey = (io, o, password, salt, length) => {
    const hash = o.md === undefined ? 'sha256' : o.md.toLowerCase();
    if (!HASHES.includes(hash)) {
        throw new Failure(`enc: Unknown message digest: ${o.md}\n`);
    }
    const secret = utf8(password);
    if (o.pbkdf2 || o.iter !== undefined) {
        return pbkdf2(hash, secret, salt, o.iter === undefined ? 10000 : iterations(o.iter), length + 16);
    }
    io.err('*** WARNING : deprecated key derivation used.\nUsing -iter or -pbkdf2 would be better.\n');
    const parts = [];
    let last = new Uint8Array(0);
    for (let have = 0; have < length + 16; have += last.length) {
        last = digestBytes(hash, concatBytes([last, secret, salt]));
        parts.push(last);
    }
    return concatBytes(parts).slice(0, length + 16);
};

/**
 * The password of enc: -k, -pass or the terminal.
 *
 * @param {Object} io
 * @param {Object} o options
 * @param {string} cipher
 * @returns {string}
 */
function* password(io, o, cipher) {
    if (o.k !== undefined) {
        return o.k;
    }
    if (o.pass !== undefined) {
        return passArgument(io, o.pass);
    }
    const what = `enter ${cipher.toUpperCase()} ${o.d ? 'decryption' : 'encryption'} password:`;
    return o.d ? yield* askSecret(what) : yield* newSecret(io, what, 1);
}

/**
 * The salt of the operation and the data without the salt header.
 *
 * @param {Object} io
 * @param {Object} o
 * @param {Uint8Array} data input
 * @returns {{salt: Uint8Array, data: Uint8Array, header: Uint8Array}}
 */
const saltOf = (io, o, data) => {
    const none = new Uint8Array(0);
    if (o.nosalt) {
        return {salt: none, data, header: none};
    }
    if (o.S !== undefined) {
        return {salt: hexOption(io, o.S, 8), data, header: none};
    }
    if (!o.d) {
        const salt = randomBytes(io.sh, 8);
        return {salt, data, header: concatBytes([utf8(MAGIC), salt])};
    }
    if (data.length < 16) {
        throw new Failure('error reading input file\n');
    }
    if (bytesToText(data.subarray(0, 8)) !== MAGIC) {
        throw new Failure('bad magic number\n');
    }
    return {salt: data.slice(8, 16), data: data.subarray(16), header: none};
};

/**
 * Key, IV and data of a cipher operation.
 *
 * @param {Object} io
 * @param {Object} o options
 * @param {string} cipher
 * @param {Uint8Array} data input
 * @returns {Object} key, iv, data, header, salt
 */
function* cipherParameters(io, o, cipher, data) {
    const length = CIPHERS[cipher];
    if (o.K !== undefined) {
        if (o.iv === undefined) {
            throw new Failure('iv undefined\n');
        }
        return {key: hexOption(io, o.K, length), iv: hexOption(io, o.iv, 16), data, header: new Uint8Array(0), salt: null};
    }
    const secret = yield* password(io, o, cipher);
    const s = saltOf(io, o, data);
    const derived = deriveKey(io, o, secret, s.salt, length);
    return {key: derived.subarray(0, length), iv: o.iv === undefined ? derived.slice(length) : hexOption(io, o.iv, 16),
        data: s.data, header: s.header, salt: s.salt};
}

const parameterText = (p) => {
    const line = (name, bytes) => `${name}=${toHex(bytes).toUpperCase()}\n`;
    return `${p.salt && p.salt.length ? line('salt', p.salt) : ''}${line('key', p.key)}${line('iv ', p.iv)}`;
};

/**
 * The enc command and the cipher commands.
 *
 * @param {Object} io
 * @param {string[]} args
 * @param {string} [alias] cipher named by the command
 * @returns {number} exit status
 */
function* enc(io, args, alias) {
    const known = Object.keys(CIPHERS);
    const {o, list} = options('enc', args.filter((a) => a !== '-base64'),
        `e d a A pbkdf2 salt nosalt p P ${known.join(' ')}`, 'in out k pass iter md S K iv');
    const coded = o.a || args.includes('-base64');
    const chosen = list.map(([name]) => name).filter((name) => known.includes(name)).pop() || alias;
    const input = o.P ? '' : io.read(o.in);
    let data = utf8(input);
    if (coded && o.d) {
        data = unwrapped(input);
    }
    if (!chosen) {
        // Without a cipher enc only copies, or codes in base64.
        let copy = input;
        if (coded) {
            copy = o.d ? bytesToText(data) : wrapped(data);
        }
        io.write(o.out, copy);
        return 0;
    }
    const p = yield* cipherParameters(io, o, chosen, data);
    if (o.p || o.P) {
        io.out(parameterText(p));
    }
    if (o.P) {
        return 0;
    }
    let result;
    let ok = true;
    if (o.d) {
        ({data: result, ok} = decryptCbc(p.key, p.iv, p.data));
    } else {
        result = concatBytes([p.header, encryptCbc(p.key, p.iv, p.data)]);
    }
    let output = bytesToText(result);
    if (coded && !o.d) {
        output = o.A ? encodeBase64(result) : wrapped(result);
    }
    io.write(o.out, output);
    if (!ok) {
        throw new Failure('bad decrypt\n');
    }
    return 0;
}

/**
 * The base64 command.
 *
 * @param {Object} io
 * @param {string[]} args
 * @returns {number} exit status
 */
function* base64Command(io, args) {
    const {o} = options('base64', args, 'd e A', 'in out');
    const input = io.read(o.in);
    let output;
    if (o.d) {
        output = bytesToText(unwrapped(input));
    } else {
        output = o.A ? encodeBase64(utf8(input)) : wrapped(utf8(input));
    }
    yield* [];
    io.write(o.out, output);
    return 0;
}

/**
 * The rand command.
 *
 * @param {Object} io
 * @param {string[]} args
 * @returns {number} exit status
 */
function* rand(io, args) {
    const {o, operands} = options('rand', args, 'hex base64', 'out');
    const count = Number(operands[0]);
    if (operands.length !== 1 || !/^\d+$/.test(operands[0]) || count > 65536) {
        throw new Failure('Usage: rand [options] num\nrand: Use -help for summary.\n');
    }
    const bytes = randomBytes(io.sh, count);
    let output = bytesToText(bytes);
    if (o.hex) {
        output = `${toHex(bytes)}\n`;
    } else if (o.base64) {
        output = wrapped(bytes);
    }
    yield* [];
    io.write(o.out, output);
    return 0;
}

/**
 * The version command.
 *
 * @param {Object} io
 * @returns {number} exit status
 */
function* version(io) {
    yield* [];
    io.out(VERSION);
    return 0;
}

const commands = Object.assign({dgst: (io, args) => dgst(io, args), enc: (io, args) => enc(io, args),
    base64: base64Command, rand, version, 's_client': sClient}, pkiCommands);
for (const hash of HASHES) {
    commands[hash] = (io, args) => dgst(io, args, hash);
}
for (const cipher of Object.keys(CIPHERS)) {
    commands[cipher] = (io, args) => enc(io, args, cipher);
}

const help = () => 'ShellLab openssl commands:\n' +
    'version dgst md5 sha1 sha256 enc aes-128-cbc aes-192-cbc aes-256-cbc base64 rand\n' +
    'genrsa genpkey rsa pkey req x509 verify s_client\n';

/**
 * The openssl command.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const openssl = (ctx) => {
    const [name, ...args] = ctx.args;
    if (name === undefined || name === 'help') {
        ctx.out(help());
        return 0;
    }
    if (!Object.prototype.hasOwnProperty.call(commands, name)) {
        ctx.err(`Invalid command '${name}'; type "help" for a list.\n`);
        return 1;
    }
    return drive(ctx, (io) => commands[name](io, args));
};

export const opensslCommands = {openssl};
