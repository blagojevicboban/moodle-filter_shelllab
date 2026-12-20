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
 * The key management of gpg: generate, list, export, import and delete.
 *
 * @module     filter_shelllab/engine/gpg_keys-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {bytesToText, concatBytes} from './sha1-lazy';
import {Failure} from './openssl_io-lazy';
import {TAG, readData, readKeys, newKey, publicBlock, secretBlock, armor, PgpError} from './pgp-lazy';
import {matches, keyLines, date, algorithm, DAYS_OF_NEW_KEY} from './gpg_home-lazy';
import {ask, confirmed, newPhrase, unlocked, input, output} from './gpg_options-lazy';

const DAY = 86400;
const UNITS = {d: DAY, w: 7 * DAY, m: 30 * DAY, y: 365 * DAY};

const RANDOM = 'We need to generate a lot of random bytes. It is a good idea to perform\n' +
    'some other action (type on the keyboard, move the mouse, utilize the\n' +
    'disks) during the prime generation; this gives the random number\n' +
    'generator a better chance to gain enough entropy.\n';

// Keys of a listing for the names on the command line.
const selected = (run, secret) => {
    const {home, operands} = run;
    const keys = home.keys().filter((k) => !secret || home.hasSecret(k));
    if (!operands.length) {
        return keys;
    }
    const found = keys.filter((k) => operands.some((n) => matches(k, n)));
    if (!found.length) {
        throw new Failure(`gpg: error reading key: No ${secret ? 'secret' : 'public'} key\n`, 2);
    }
    return found;
};

/**
 * List public or secret keys.
 *
 * @param {Object} run
 * @param {boolean} secret
 * @param {boolean} spaced
 */
function* listing(run, secret, spaced) {
    const {io, home, operands} = run;
    home.checkTrust();
    const keys = selected(run, secret);
    if (keys.length && !operands.length) {
        io.out(`${home.pubring}\n${'-'.repeat(home.pubring.length)}\n`);
    }
    for (const key of keys) {
        io.out(keyLines(io, home, key, {secret, spaced, 'long': run.o.keyidFormat === 'long'}));
    }
    yield* [];
    return 0;
}

// The seconds of an expiry argument: default, never, 0 or a number of days, weeks, months or years.
const lifetime = (text) => {
    if (text === undefined || text === 'default' || text === '-') {
        return DAYS_OF_NEW_KEY;
    }
    if (text === 'never' || text === 'none' || text === '0') {
        return 0;
    }
    const m = /^(\d+)([dwmy]?)$/.exec(text);
    if (!m) {
        throw new Failure('gpg: Key generation failed: Invalid value\n', 2);
    }
    return Number(m[1]) * (UNITS[m[2]] || DAY);
};

/**
 * Make and store a key pair.
 *
 * @param {Object} run
 * @param {string} uid
 * @param {Object} options expires, subExpires, encryption
 * @returns {Object} the key
 */
function* create(run, uid, options) {
    const {io, home} = run;
    const secret = yield* newPhrase(run);
    if (secret === null) {
        throw new Failure('gpg: agent_genkey failed: No passphrase given\ngpg: key generation failed: No passphrase given\n', 2);
    }
    home.trustdb();
    const key = newKey(io.sh, uid, Object.assign({now: io.sh.clock}, options));
    home.saveKeys(home.keys().concat([key]));
    home.saveSecret(key, secret);
    home.setUltimate(key, true);
    const folder = `${home.dir}/openpgp-revocs.d`;
    if (!io.ctx.vfs.exists(folder, io.sh.cwd)) {
        io.ctx.vfs.mkdir(folder, io.sh.cwd, 0o700);
        io.err(`gpg: directory '${folder}' created\n`);
    }
    const certificate = `${folder}/${key.fingerprint}.rev`;
    io.ctx.vfs.writeFile(certificate, io.sh.cwd, `This is a revocation certificate for the OpenPGP key of ${uid}.\n`);
    io.err(`gpg: revocation certificate stored as '${certificate}'\n`);
    return key;
}

const announce = (run, key) => {
    run.io.out('public and secret key created and signed.\n\n');
    run.io.out(keyLines(run.io, run.home, key, {unmarked: true}));
};

/**
 * May a key with a user ID that exists already be made, and does the person want it?
 *
 * @param {Object} run
 * @param {string} uid
 */
function* wanted(run, uid) {
    const {io, home} = run;
    if (home.keys().some((k) => k.uid === uid) && !run.o.yes) {
        const text = `gpg: A key for "${uid}" already exists\n`;
        if (run.o.batch) {
            throw new Failure(text, 2);
        }
        io.err(text);
        if (!(yield* confirmed(run, 'Create anyway? (y/N) '))) {
            return false;
        }
    }
    if (run.o.batch) {
        return true;
    }
    io.err(`About to create a key for:\n    "${uid}"\n\n`);
    const answer = yield* ask(run, 'Continue? (Y/n) ');
    return answer !== null && !/^n/i.test(answer);
}

/**
 * The --quick-generate-key command.
 *
 * @param {Object} run
 */
function* quickGenerate(run) {
    const [uid, algo = 'default', , expire] = run.operands;
    if (uid === undefined) {
        throw new Failure('usage: gpg [options] --quick-generate-key USER-ID [ALGO [USAGE [EXPIRE]]]\n', 2);
    }
    if (!['default', '-', 'future-default', 'ed25519'].includes(algo)) {
        throw new Failure('gpg: this lab makes only ed25519 keys\ngpg: key generation failed: Unknown elliptic curve\n', 2);
    }
    const seconds = lifetime(expire);
    if (!(yield* wanted(run, uid))) {
        return 2;
    }
    if (!run.o.batch) {
        run.io.err(RANDOM);
    }
    const key = yield* create(run, uid, {expires: seconds, subExpires: expire === undefined ? 0 : seconds,
        encryption: algo !== 'ed25519'});
    if (!run.o.batch) {
        announce(run, key);
    }
    return 0;
}

const NAME_RULES = [
    [(t) => t.length >= 5, 'Name must be at least 5 characters long\n'],
    [(t) => !/^\d/.test(t), 'Name may not start with a digit\n'],
    [(t) => !/[<>]/.test(t), 'Invalid character in name\n'],
];

/**
 * Ask for the real name until it is acceptable.
 *
 * @param {Object} run
 */
function* realName(run) {
    for (;;) {
        const text = yield* ask(run, 'Real name: ');
        const broken = text ? NAME_RULES.find(([rule]) => !rule(text)) : undefined;
        if (!broken) {
            return text;
        }
        run.io.err(broken[1]);
    }
}

/**
 * Ask for the mail address until it is acceptable.
 *
 * @param {Object} run
 */
function* address(run) {
    for (;;) {
        const text = yield* ask(run, 'Email address: ');
        if (!text || /^[^\s<>@]+@[^\s<>@]+$/.test(text)) {
            return text;
        }
        run.io.err('Not a valid email address\n');
    }
}

/**
 * The dialog about the user ID; null when the person quits.
 *
 * @param {Object} run
 */
function* userId(run) {
    const parts = {n: yield* realName(run), e: yield* address(run)};
    for (;;) {
        const uid = [parts.n, parts.e ? `<${parts.e}>` : ''].filter((p) => p).join(' ');
        if (!uid) {
            return null;
        }
        run.io.err(`You selected this USER-ID:\n    "${uid}"\n\n`);
        const answer = (yield* ask(run, 'Change (N)ame, (E)mail, or (O)kay/(Q)uit? ')) || 'q';
        const choice = answer[0].toLowerCase();
        if (choice === 'q') {
            return null;
        }
        if (choice === 'o') {
            return uid;
        }
        if (choice === 'n') {
            parts.n = yield* realName(run);
        } else if (choice === 'e') {
            parts.e = yield* address(run);
        }
    }
}

/**
 * The dialog of --gen-key.
 *
 * @param {Object} run
 */
function* generate(run) {
    const {io} = run;
    if (run.o.batch) {
        throw new Failure('gpg: use --quick-generate-key in batch mode\n', 2);
    }
    io.err('Note: Use "gpg --full-generate-key" for a full featured key generation dialog.\n\n' +
        'GnuPG needs to construct a user ID to identify your key.\n\n');
    const uid = yield* userId(run);
    if (uid === null) {
        throw new Failure('gpg: Key generation canceled.\n', 2);
    }
    io.err(RANDOM);
    announce(run, yield* create(run, uid, {expires: DAYS_OF_NEW_KEY, subExpires: DAYS_OF_NEW_KEY, encryption: true}));
    return 0;
}

/**
 * The packets of one key to export.
 *
 * @param {Object} run
 * @param {Object} key
 * @param {boolean} secret
 */
function* exported(run, key, secret) {
    if (!secret) {
        return publicBlock(key);
    }
    const stored = run.home.secret(key);
    yield* unlocked(run, stored, (reason) => new Failure(`gpg: key ${key.fingerprint}: error receiving key from agent: ` +
        `${reason} - skipped\ngpg: WARNING: nothing exported\n`, 2));
    return secretBlock(run.io.sh, stored);
}

/**
 * Export public or secret keys.
 *
 * @param {Object} run
 * @param {boolean} secret
 */
function* exportKeys(run, secret) {
    const {io, home, operands} = run;
    const keys = home.keys().filter((k) => (!operands.length || operands.some((n) => matches(k, n))) &&
        (!secret || home.hasSecret(k)));
    if (!keys.length) {
        io.err('gpg: WARNING: nothing exported\n');
        return 0;
    }
    const parts = [];
    for (const key of keys) {
        parts.push(yield* exported(run, key, secret));
    }
    const data = concatBytes(parts);
    const label = secret ? 'PRIVATE KEY BLOCK' : 'PUBLIC KEY BLOCK';
    yield* output(run, undefined, run.o.armor ? armor(label, data) : bytesToText(data), 'export');
    return 0;
}

const keyPackets = (content) => {
    try {
        const list = readData(content);
        return list.some((p) => p.tag === TAG.PUBLIC || p.tag === TAG.SECRET) ? list : null;
    } catch (e) {
        if (!(e instanceof PgpError)) {
            throw e;
        }
        return null;
    }
};

const addSecret = (run, key, count) => {
    const {io, home} = run;
    count.secretRead++;
    if (home.hasSecret(key)) {
        count.secretUnchanged++;
        return;
    }
    home.saveSecret(key, '');
    io.err(`gpg: key ${key.id}: secret key imported\n`);
    count.secretImported++;
};

const addKey = (run, key, count) => {
    const {io, home} = run;
    if (home.keys().some((k) => k.fingerprint === key.fingerprint)) {
        io.err(`gpg: key ${key.id}: "${key.uid}" not changed\n`);
        count.unchanged++;
    } else {
        home.saveKeys(home.keys().concat([key]));
        io.err(`gpg: key ${key.id}: public key "${key.uid}" imported\n`);
        count.imported++;
    }
    if (key.secret) {
        addSecret(run, key, count);
    }
};

const TOTALS = [['imported', '              imported'], ['unchanged', '             unchanged'],
    ['secretRead', '      secret keys read'], ['secretImported', '  secret keys imported'],
    ['secretUnchanged', ' secret keys unchanged']];

const importFile = (run, path, count) => {
    const {io, home} = run;
    const list = keyPackets(input(run, path, 'import'));
    if (!list) {
        io.err('gpg: no valid OpenPGP data found.\n');
        return 2;
    }
    home.trustdb();
    const {keys, skipped} = readKeys(list);
    if (skipped) {
        io.err('gpg: key skipped: unsupported algorithm or no valid user ID (this lab reads ed25519 keys)\n');
    }
    count.total += keys.length + skipped;
    keys.forEach((k) => addKey(run, k, count));
    return skipped ? 2 : 0;
};

/**
 * Import the keys of files.
 *
 * @param {Object} run
 */
function* importKeys(run) {
    const count = {total: 0, imported: 0, unchanged: 0, secretRead: 0, secretImported: 0, secretUnchanged: 0};
    let status = 0;
    for (const path of run.operands.length ? run.operands : [undefined]) {
        status = Math.max(status, importFile(run, path, count));
    }
    run.io.err(`gpg: Total number processed: ${count.total}\n`);
    TOTALS.filter(([name]) => count[name]).forEach(([name, label]) => run.io.err(`gpg: ${label}: ${count[name]}\n`));
    yield* [];
    return status;
}

const summary = (key, secret) => `${secret ? 'sec' : 'pub'}  ${algorithm(key.primary)}/${key.id} ` +
    `${date(key.primary.created)} ${key.uid}\n`;

/**
 * May a part of a key be deleted? Questions, or --batch --yes with a fingerprint.
 *
 * @param {Object} run
 * @param {Object} key
 * @param {string} name
 * @param {boolean} secret
 */
function* mayDelete(run, key, name, secret) {
    if (run.o.batch) {
        if (!run.o.yes || name.replace(/\s/g, '').length !== 40) {
            throw new Failure('gpg: can\'t do this in batch mode\ngpg: (unless you specify the key by fingerprint)\n' +
                `gpg: ${name}: delete key failed: End of file\n`, 2);
        }
        return true;
    }
    run.io.err(`\n${summary(key, secret)}\n`);
    if (!(yield* confirmed(run, 'Delete this key from the keyring? (y/N) '))) {
        return false;
    }
    return !secret || (yield* confirmed(run, 'This is a secret key! - really delete? (y/N) '));
}

// The key to delete for a name, or a refusal.
const doomed = (run, name, kind) => {
    const {home} = run;
    const key = home.keys().find((k) => matches(k, name) && (kind !== 'secret' || home.hasSecret(k)));
    if (!key) {
        throw new Failure(`gpg: key "${name}" not found: Not found\ngpg: ${name}: delete key failed: Not found\n`, 2);
    }
    if (kind === 'public' && home.hasSecret(key)) {
        throw new Failure(`gpg: there is a secret key for public key "${name}"!\n` +
            'gpg: use option "--delete-secret-keys" to delete it first.\n', 2);
    }
    return key;
};

/**
 * Delete the key of one name.
 *
 * @param {Object} run
 * @param {string} name
 * @param {string} kind
 */
function* deleteKey(run, name, kind) {
    const {home} = run;
    const key = doomed(run, name, kind);
    if (kind !== 'public' && home.hasSecret(key)) {
        if (!(yield* mayDelete(run, key, name, true))) {
            return false;
        }
        home.removeSecret(key);
    }
    if (kind !== 'secret') {
        if (!(yield* mayDelete(run, key, name, false))) {
            return false;
        }
        home.saveKeys(home.keys().filter((k) => k.fingerprint !== key.fingerprint));
        home.setUltimate(key, false);
    }
    return true;
}

/**
 * Delete the keys of the names on the command line.
 *
 * @param {Object} run
 * @param {string} kind
 */
function* deleteKeys(run, kind) {
    if (!run.operands.length) {
        throw new Failure('usage: gpg [options] --delete-keys user-id\n', 2);
    }
    for (const name of run.operands) {
        if (!(yield* deleteKey(run, name, kind))) {
            return 2;
        }
    }
    return 0;
}

export const keyCommands = {
    list: (run) => listing(run, false, false),
    listSecret: (run) => listing(run, true, false),
    fingerprint: (run) => listing(run, false, true),
    listSecretSpaced: (run) => listing(run, true, true),
    quickGenerate,
    generate,
    'export': (run) => exportKeys(run, false),
    exportSecret: (run) => exportKeys(run, true),
    'import': importKeys,
    'delete': (run) => deleteKeys(run, 'public'),
    deleteSecret: (run) => deleteKeys(run, 'secret'),
    deleteBoth: (run) => deleteKeys(run, 'both'),
};
