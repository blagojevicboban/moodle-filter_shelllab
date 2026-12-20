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
 * The signatures and encryption of gpg.
 *
 * @module     filter_shelllab/engine/gpg_messages-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {utf8, bytesToText, concatBytes} from './sha1-lazy';
import {strftime} from './builtins_sys-lazy';
import {Failure} from './openssl_io-lazy';
import {TAG, PgpError, readData, literal, literalData, signedMessage, documentSignature, canonicalText, readSignature,
    checkSignature, armor, recipientPacket, recipientId, recipientSession, passSession, phraseSession, sealed,
    opened} from './pgp-lazy';
import {randomBytes} from './rsa-lazy';
import {matches, grouped, date, algorithm} from './gpg_home-lazy';
import {confirmed, phrase, newPhrase, unlocked, input, output} from './gpg_options-lazy';

const CLEAR_START = '-----BEGIN PGP SIGNED MESSAGE-----';
const SIGNATURE_START = '-----BEGIN PGP SIGNATURE-----';

const ACTIONS = {sign: 'signing', clearsign: 'clear-sign', detach: 'signing', signEncrypt: 'sign+encrypt',
    encrypt: 'encryption', symmetric: 'symmetric encryption', signSymmetric: 'symmetric encryption'};

const single = (run) => {
    if (run.operands.length > 1) {
        throw new Failure('gpg: only one file at a time\n', 2);
    }
    return run.operands[0] === '-' ? undefined : run.operands[0];
};

// The start of the last line of an error, such as "m.txt: encryption".
const actionOf = (run, path) => {
    const named = path !== undefined && run.command !== 'detach' && run.command !== 'sign';
    return `${named ? `${path}: ` : ''}${ACTIONS[run.command]}`;
};

/**
 * The secret key that signs: that of --local-user, else the first one.
 *
 * @param {Object} run
 * @param {string} action
 * @returns {Object} the key with secrets
 */
function* signer(run, action) {
    const {io, home} = run;
    const name = run.o.user;
    const key = home.keys().find((k) => home.hasSecret(k) && !home.expired(k) && (name === undefined || matches(k, name)));
    if (!key) {
        io.err(name === undefined ? 'gpg: no default secret key: No secret key\n' : `gpg: skipped "${name}": No secret key\n`);
        throw new Failure(`gpg: ${action} failed: No secret key\n`, 2);
    }
    home.checkTrust();
    return yield* unlocked(run, home.secret(key), (reason) => new Failure(`gpg: signing failed: ${reason}\n` +
        `gpg: ${action} failed: ${reason}\n`, 2));
}

const written = (run, data, label = 'MESSAGE') => (run.o.armor ? armor(label, data) : bytesToText(data));

const target = (run, path, binary) => (path === undefined ? undefined : `${path}${run.o.armor ? '.asc' : binary}`);

const baseName = (path) => (path || '').split('/').pop();

/**
 * Sign a file as a message.
 *
 * @param {Object} run
 */
function* sign(run) {
    const path = single(run);
    const action = actionOf(run, path);
    const content = input(run, path, action);
    const key = yield* signer(run, action);
    const message = signedMessage(key, baseName(path), utf8(content), run.io.sh.clock);
    yield* output(run, target(run, path, '.gpg'), written(run, message), action);
    return 0;
}

/**
 * Make a detached signature.
 *
 * @param {Object} run
 */
function* detach(run) {
    const path = single(run);
    const action = actionOf(run, path);
    const content = input(run, path, action);
    const key = yield* signer(run, action);
    const signature = documentSignature(key, utf8(content), run.io.sh.clock);
    yield* output(run, target(run, path, '.sig'), written(run, signature, 'SIGNATURE'), action);
    return 0;
}

const textLines = (content) => {
    const lines = content.split('\n');
    if (content.endsWith('\n')) {
        lines.pop();
    }
    return lines;
};

/**
 * Sign a text and keep it readable.
 *
 * @param {Object} run
 */
function* clearsign(run) {
    const path = single(run);
    const action = actionOf(run, path);
    const content = input(run, path, action);
    const key = yield* signer(run, action);
    const lines = textLines(content);
    const signature = documentSignature(key, canonicalText(lines), run.io.sh.clock, true);
    const body = lines.map((l) => `${l.startsWith('-') ? '- ' : ''}${l}\n`).join('');
    const message = `${CLEAR_START}\nHash: SHA512\n\n${body}${armor('SIGNATURE', signature)}`;
    yield* output(run, path === undefined ? undefined : `${path}.asc`, message, action);
    return 0;
}

const when = (seconds) => strftime(seconds, '%a %b %e %T %Y %Z');

// What follows a signature that could be checked.
const judge = (run, key, good) => {
    const {io, home} = run;
    const validity = home.validity(key).replace(/\[ +/, '[').replace(/ +\]/, ']');
    io.err(`gpg: ${good ? 'Good' : 'BAD'} signature from "${key.uid}" ${validity}\n`);
    if (!good) {
        return 1;
    }
    if (home.expired(key)) {
        io.err('gpg: Note: This key has expired!\n');
    } else if (!home.isUltimate(key)) {
        io.err('gpg: WARNING: This key is not certified with a trusted signature!\n' +
            'gpg:          There is no indication that the signature belongs to the owner.\n' +
            `Primary key fingerprint: ${grouped(key.fingerprint)}\n`);
    }
    return 0;
};

/**
 * Check one signature and report on it.
 *
 * @param {Object} run
 * @param {Uint8Array} body of the signature packet
 * @param {Function} data (signature) => the signed bytes
 * @returns {number} exit status: 0 good, 1 bad, 2 not checkable
 */
const check = (run, body, data) => {
    const {io, home} = run;
    const signature = readSignature(body);
    io.err(`gpg: Signature made ${when(signature.created)}\n` +
        `gpg:                using EDDSA key ${signature.issuerFingerprint || signature.issuer}\n` +
        (signature.signer ? `gpg:                issuer "${signature.signer}"\n` : ''));
    const key = home.keys().find((k) => k.id === signature.issuer);
    if (!key) {
        io.err('gpg: Can\'t check signature: No public key\n');
        return 2;
    }
    home.checkTrust();
    return judge(run, key, checkSignature(key.primary, signature, data(signature)));
};

const signedBytes = (data) => (signature) => (signature.type === 1 ? canonicalText(textLines(bytesToText(data))) : data);

// The lines and the signature of a cleartext signed message, or null.
const cleartext = (content) => {
    const lines = content.split('\n').map((l) => l.replace(/\r$/, ''));
    const start = lines.indexOf(CLEAR_START);
    const end = lines.indexOf(SIGNATURE_START, start + 1);
    const blank = lines.indexOf('', start + 1);
    if (start < 0 || end < 0 || blank < 0 || blank >= end) {
        return null;
    }
    return {lines: lines.slice(blank + 1, end).map((l) => (l.startsWith('- ') ? l.slice(2) : l)),
        signature: lines.slice(end).join('\n')};
};

const checkClear = (run, message) => {
    const signature = readData(message.signature).find((p) => p.tag === TAG.SIGNATURE);
    if (!signature) {
        throw new PgpError('no signature found');
    }
    return check(run, signature.body, () => canonicalText(message.lines));
};

// The packets of a file, or null when it holds none.
const dataOf = (content) => {
    try {
        return readData(content);
    } catch (e) {
        if (!(e instanceof PgpError)) {
            throw e;
        }
        return null;
    }
};

// Signatures and content of the packets of a message.
const signedParts = (list) => {
    if (list.some((p) => p.tag === TAG.COMPRESSED)) {
        throw new Failure('gpg: compressed data is not supported in this lab\n', 2);
    }
    const text = list.find((p) => p.tag === TAG.LITERAL);
    return {data: text ? literalData(text.body) : null, signatures: list.filter((p) => p.tag === TAG.SIGNATURE)};
};

const checkAll = (run, signatures, data) => signatures.reduce((status, s) => Math.max(status, check(run, s.body,
    signedBytes(data))), 0);

const NOT_VERIFIED = 'gpg: no valid OpenPGP data found.\ngpg: the signature could not be verified.\n' +
    'Please remember that the signature file (.sig or .asc)\nshould be the first file given on the command line.\n';

// The data of a detached signature: the other files, or the file the signature is named after.
const detachedData = (run, path, files) => {
    if (files.length) {
        return concatBytes(files.map((f) => utf8(input(run, f, 'verify signatures'))));
    }
    const assumed = path === undefined ? '' : path.replace(/\.(asc|sig|sign)$/, '');
    if (assumed && assumed !== path && run.io.ctx.vfs.exists(assumed, run.io.sh.cwd)) {
        run.io.err(`gpg: assuming signed data in '${assumed}'\n`);
        return utf8(input(run, assumed, 'verify signatures'));
    }
    throw new Failure('gpg: no signed data\ngpg: can\'t hash datafile: No data\n', 2);
};

/**
 * Check signatures.
 *
 * @param {Object} run
 */
function* verify(run) {
    const [path, ...files] = run.operands;
    const content = input(run, path, 'verify signatures');
    yield* [];
    const clear = cleartext(content);
    if (clear) {
        return checkClear(run, clear);
    }
    const list = dataOf(content);
    const parts = list ? signedParts(list) : {data: null, signatures: []};
    if (!parts.signatures.length) {
        run.io.err(NOT_VERIFIED);
        return 2;
    }
    return checkAll(run, parts.signatures, parts.data || detachedData(run, path, files));
}

/**
 * Ask whether a key that nothing vouches for may be used anyway.
 *
 * @param {Object} run
 * @param {Object} key
 */
function* anyway(run, key) {
    const {io} = run;
    io.err(`gpg: ${key.sub.id}: There is no assurance this key belongs to the named user\n`);
    if (run.o.batch) {
        return false;
    }
    io.err(`\nsub  ${algorithm(key.sub)}/${key.sub.id} ${date(key.sub.created)} ${key.uid}\n` +
        ` Primary key fingerprint: ${grouped(key.fingerprint)}\n` +
        `      Subkey fingerprint: ${grouped(key.sub.fingerprint)}\n\n` +
        'It is NOT certain that the key belongs to the person named\n' +
        'in the user ID.  If you *really* know what you are doing,\n' +
        'you may answer the next question with yes.\n\n');
    return yield* confirmed(run, 'Use this key anyway? (y/N) ');
}

/**
 * The key of a recipient that may be encrypted to.
 *
 * @param {Object} run
 * @param {string} name
 * @param {string} action
 */
function* recipient(run, name, action) {
    const {io, home} = run;
    const refuse = (reason) => new Failure(`gpg: ${name}: skipped: ${reason}\ngpg: ${action} failed: ${reason}\n`, 2);
    const found = home.keys().filter((k) => matches(k, name));
    if (!found.length) {
        throw refuse('No public key');
    }
    const key = found.find((k) => k.sub && !home.expired(k) && !(k.sub.expires && k.sub.expires <= io.sh.clock));
    if (!key) {
        throw refuse('Unusable public key');
    }
    home.checkTrust();
    if (home.isUltimate(key) || run.o.trustModel === 'always' || (yield* anyway(run, key))) {
        return key;
    }
    throw new Failure(`gpg: ${action} failed: Unusable public key\n`, 2);
}

/**
 * The keys of all recipients.
 *
 * @param {Object} run
 * @param {string} action
 */
function* recipients(run, action) {
    const names = run.recipients.slice();
    if (!names.length && !run.o.batch) {
        const typed = yield {prompt: 'Enter the user ID.  End with an empty line: ', secret: false};
        names.push(...(typed || '').trim() ? [typed.trim()] : []);
    }
    if (!names.length) {
        throw new Failure(`gpg: no valid addressees\ngpg: ${action} failed: No user ID\n`, 2);
    }
    const keys = [];
    for (const name of names) {
        keys.push(yield* recipient(run, name, action));
    }
    return keys;
}

/**
 * The packets to encrypt: the file, signed when asked.
 *
 * @param {Object} run
 * @param {string|undefined} path
 * @param {string} content
 * @param {boolean} signing
 * @param {string} action
 */
function* inner(run, path, content, signing, action) {
    const now = run.io.sh.clock;
    if (!signing) {
        return literal(baseName(path), utf8(content), now);
    }
    return signedMessage(yield* signer(run, action), baseName(path), utf8(content), now);
}

/**
 * Encrypt to public keys.
 *
 * @param {Object} run
 * @param {boolean} signing
 */
function* encrypt(run, signing) {
    const {io} = run;
    const path = single(run);
    const action = actionOf(run, path);
    const content = input(run, path, action);
    const keys = yield* recipients(run, action);
    const data = yield* inner(run, path, content, signing, action);
    const session = randomBytes(io.sh, 32);
    const message = concatBytes([...keys.map((k) => recipientPacket(io.sh, k.sub, session)), sealed(io.sh, session, data)]);
    yield* output(run, target(run, path, '.gpg'), written(run, message), action);
    return 0;
}

/**
 * Encrypt with a pass phrase.
 *
 * @param {Object} run
 * @param {boolean} signing
 */
function* symmetric(run, signing) {
    const {io} = run;
    const path = single(run);
    const action = actionOf(run, path);
    const content = input(run, path, action);
    const data = yield* inner(run, path, content, signing, action);
    const secret = yield* newPhrase(run);
    if (!secret) {
        throw new Failure(`gpg: error creating passphrase: Invalid passphrase\ngpg: ${action} failed: Invalid passphrase\n`, 2);
    }
    const session = passSession(io.sh, secret);
    const message = concatBytes([session.packet, sealed(io.sh, session.key, data)]);
    yield* output(run, target(run, path, '.gpg'), written(run, message), action);
    return 0;
}

const failed = (reason) => new Failure(`gpg: decryption failed: ${reason}\n`, 2);

/**
 * The session key through one of the secret keys of the home folder, or null.
 *
 * @param {Object} run
 * @param {Array} list
 */
function* byKey(run, list) {
    const {io, home} = run;
    for (const p of list.filter((q) => q.tag === TAG.PKESK)) {
        const id = recipientId(p.body);
        const key = home.keys().find((k) => k.sub && k.sub.id === id);
        if (!key) {
            io.err(`gpg: encrypted with ECDH key, ID ${id}\n`);
            continue;
        }
        io.err(`gpg: encrypted with ${algorithm(key.sub)} key, ID ${id}, created ${date(key.sub.created)}\n` +
            `      "${key.uid}"\n`);
        if (home.hasSecret(key)) {
            const own = yield* unlocked(run, home.secret(key), (reason) => new Failure(
                `gpg: public key decryption failed: ${reason}\ngpg: decryption failed: No secret key\n`, 2));
            return recipientSession(own.sub, p.body);
        }
    }
    return null;
}

/**
 * The session key through a pass phrase, or null.
 *
 * @param {Object} run
 * @param {Array} list
 */
function* byPhrase(run, list) {
    const p = list.find((q) => q.tag === TAG.SKESK);
    if (!p) {
        return null;
    }
    run.io.err('gpg: AES256.CFB encrypted data\n');
    const secret = yield* phrase(run);
    run.io.err('gpg: encrypted with 1 passphrase\n');
    if (secret === null) {
        throw failed('No secret key');
    }
    const session = phraseSession(p.body, secret);
    if (!session) {
        throw failed('Bad session key');
    }
    return Object.assign({symmetric: true}, session);
}

/**
 * The packets inside an encrypted message; other messages are returned as they are.
 *
 * @param {Object} run
 * @param {Array} list
 */
function* decrypted(run, list) {
    if (list.some((p) => p.tag === TAG.AEAD)) {
        throw new Failure('gpg: AEAD encrypted data is not supported in this lab (encrypt with --rfc4880)\n', 2);
    }
    const data = list.find((p) => p.tag === TAG.SEALED);
    if (!data) {
        return list;
    }
    const session = (yield* byKey(run, list)) || (yield* byPhrase(run, list));
    if (!session) {
        run.io.err('gpg: public key decryption failed: No secret key\n');
        throw failed('No secret key');
    }
    const inside = opened(session.key, data.body);
    if (!inside) {
        throw failed(session.symmetric ? 'Bad session key' : 'Bad data');
    }
    return inside;
}

const noData = () => new Failure('gpg: no valid OpenPGP data found.\ngpg: decrypt_message failed: Unknown system error\n', 2);

/**
 * Decrypt a file and check its signatures.
 *
 * @param {Object} run
 */
function* decrypt(run) {
    const path = single(run);
    const content = input(run, path, 'decrypt_message');
    const clear = cleartext(content);
    if (clear) {
        yield* output(run, undefined, clear.lines.map((l) => `${l.replace(/[ \t]+$/, '')}\n`).join(''), 'decrypt_message');
        return checkClear(run, clear);
    }
    const list = dataOf(content);
    if (!list) {
        throw noData();
    }
    const parts = signedParts(yield* decrypted(run, list));
    if (!parts.data) {
        throw noData();
    }
    yield* output(run, undefined, bytesToText(parts.data), 'decrypt_message');
    return checkAll(run, parts.signatures, parts.data);
}

export const messageCommands = {
    sign,
    detach,
    clearsign,
    verify,
    encrypt: (run) => encrypt(run, false),
    signEncrypt: (run) => encrypt(run, true),
    symmetric: (run) => symmetric(run, false),
    signSymmetric: (run) => symmetric(run, true),
    decrypt,
};
