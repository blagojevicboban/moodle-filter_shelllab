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
 * The command line of gpg, its questions, pass phrases and files.
 *
 * @module     filter_shelllab/engine/gpg_options-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {Failure} from './openssl_io-lazy';
import {plainLines} from './builtins_text2-lazy';
import {FsError, ERRORS} from './vfs-lazy';
import {unlock, isProtected} from './pgp-lazy';

const COMMANDS = {
    'version': 'version', 'help': 'help', 'h': 'help',
    'list-keys': 'list', 'list-public-keys': 'list', 'k': 'list', 'list-secret-keys': 'listSecret', 'K': 'listSecret',
    'fingerprint': 'fingerprint', 'quick-gen-key': 'quickGenerate', 'quick-generate-key': 'quickGenerate',
    'gen-key': 'generate', 'generate-key': 'generate', 'full-gen-key': 'generate', 'full-generate-key': 'generate',
    'export': 'export', 'export-secret-keys': 'exportSecret', 'import': 'import',
    'delete-key': 'delete', 'delete-keys': 'delete', 'delete-secret-key': 'deleteSecret',
    'delete-secret-keys': 'deleteSecret', 'delete-secret-and-public-key': 'deleteBoth',
    'delete-secret-and-public-keys': 'deleteBoth',
    'sign': 'sign', 's': 'sign', 'clearsign': 'clearsign', 'clear-sign': 'clearsign', 'detach-sign': 'detach', 'b': 'detach',
    'verify': 'verify', 'encrypt': 'encrypt', 'e': 'encrypt', 'decrypt': 'decrypt', 'd': 'decrypt',
    'symmetric': 'symmetric', 'c': 'symmetric',
};

const FLAGS = {
    'armor': 'armor', 'a': 'armor', 'batch': 'batch', 'yes': 'yes', 'quiet': 'quiet', 'q': 'quiet', 'no-tty': 'noTty',
    'verbose': 'verbose', 'v': 'verbose',
};

const VALUES = {
    'output': 'output', 'o': 'output', 'recipient': 'recipient', 'r': 'recipient', 'local-user': 'user', 'u': 'user',
    'default-key': 'user', 'passphrase': 'passphrase', 'passphrase-fd': 'passphraseFd', 'pinentry-mode': 'pinentry',
    'trust-model': 'trustModel', 'keyid-format': 'keyidFormat', 'homedir': 'homedir',
};

// Pairs of commands that gpg allows together.
const PAIRS = {
    'encrypt sign': 'signEncrypt', 'sign symmetric': 'signSymmetric', 'fingerprint list': 'fingerprint',
    'fingerprint listSecret': 'listSecretSpaced', 'clearsign sign': 'clearsign', 'detach sign': 'detach',
};

const has = (table, name) => Object.prototype.hasOwnProperty.call(table, name);

const combined = (first, second) => {
    if (first === null || first === second) {
        return second;
    }
    const pair = [first, second].sort().join(' ');
    if (!PAIRS[pair]) {
        throw new Failure('gpg: conflicting commands\n', 2);
    }
    return PAIRS[pair];
};

const take = (run, name, value, shown) => {
    if (has(COMMANDS, name)) {
        run.command = combined(run.command, COMMANDS[name]);
        return;
    }
    if (has(FLAGS, name)) {
        run.o[FLAGS[name]] = true;
        return;
    }
    if (!has(VALUES, name)) {
        throw new Failure(`gpg: invalid option "${shown}"\n`, 2);
    }
    const text = value();
    if (text === undefined) {
        throw new Failure(`gpg: missing argument for option "${shown}"\n`, 2);
    }
    if (VALUES[name] === 'recipient') {
        run.recipients.push(text);
    } else {
        run.o[VALUES[name]] = text;
    }
};

// A bundle of short options, such as -sea or -rana.
const bundle = (run, a, next) => {
    for (let k = 1; k < a.length; k++) {
        const rest = a.slice(k + 1);
        take(run, a[k], rest ? () => rest : next, `-${a[k]}`);
        if (has(VALUES, a[k])) {
            return;
        }
    }
};

/**
 * The command, options and operands of the arguments.
 *
 * @param {string[]} args
 * @returns {{command: string|null, o: Object, recipients: string[], operands: string[]}}
 */
export const parseArguments = (args) => {
    const run = {command: null, o: {}, recipients: [], operands: []};
    let i = 0;
    const next = () => args[++i];
    for (; i < args.length; i++) {
        const a = args[i];
        if (a === '--') {
            run.operands.push(...args.slice(i + 1));
            break;
        }
        if (a.startsWith('--')) {
            const equals = a.indexOf('=');
            const name = a.slice(2, equals < 0 ? a.length : equals);
            take(run, name, equals < 0 ? next : () => a.slice(equals + 1), a);
        } else if (a.length > 1 && a.startsWith('-')) {
            bundle(run, a, next);
        } else {
            run.operands.push(a);
        }
    }
    return run;
};

const silent = (run) => run.o.batch || run.o.noTty;

/**
 * Ask a question; in batch mode the answer is null.
 *
 * @param {Object} run
 * @param {string} prompt
 * @returns {string|null}
 */
export function* ask(run, prompt) {
    if (silent(run)) {
        return null;
    }
    const answer = yield {prompt, secret: false};
    return (answer || '').trim();
}

/**
 * Ask a yes or no question; no is the default.
 *
 * @param {Object} run
 * @param {string} prompt
 */
export function* confirmed(run, prompt) {
    const answer = yield* ask(run, prompt);
    return answer !== null && /^y(es)?$/i.test(answer);
}

/**
 * The pass phrase of --passphrase or --passphrase-fd 0, or undefined.
 *
 * @param {Object} run
 * @returns {string|undefined}
 */
const givenPhrase = (run) => {
    if (!run.o.batch && run.o.pinentry !== 'loopback') {
        return undefined;
    }
    if (run.o.passphraseFd === '0') {
        return plainLines(run.io.ctx.stdin)[0] || '';
    }
    return run.o.passphrase;
};

/**
 * A pass phrase from the options or the terminal; null when none can be read.
 *
 * @param {Object} run
 * @param {string} [prompt]
 * @returns {string|null}
 */
export function* phrase(run, prompt = 'Enter passphrase: ') {
    const given = givenPhrase(run);
    if (given !== undefined) {
        return given;
    }
    if (silent(run)) {
        return null;
    }
    return yield {prompt, secret: true, optional: true};
}

/**
 * A new pass phrase, repeated when it is typed on the terminal.
 *
 * @param {Object} run
 * @returns {string|null}
 */
export function* newPhrase(run) {
    const first = yield* phrase(run);
    if (first === null || givenPhrase(run) !== undefined) {
        return first;
    }
    const again = yield* phrase(run, 'Repeat passphrase: ');
    return again === first ? first : null;
}

/** Seconds the agent remembers a pass phrase. */
const CACHE = 600;

/**
 * Open the secrets of a secret key, asking for its pass phrase when it has one that the agent does not remember.
 *
 * @param {Object} run
 * @param {Object} key secret key as read
 * @param {Function} failed (reason) => Failure
 * @returns {Object} the key with secrets
 */
export function* unlocked(run, key, failed) {
    const sh = run.io.sh;
    sh.gpgAgent = sh.gpgAgent || new Map();
    let secret = '';
    if (isProtected(key.primary)) {
        const cached = sh.gpgAgent.get(key.fingerprint);
        secret = cached && cached.until > sh.clock ? cached.phrase : yield* phrase(run);
        if (secret === null) {
            throw failed('Inappropriate ioctl for device');
        }
    }
    const primary = unlock(key.primary, secret);
    if (!primary) {
        throw failed('Bad passphrase');
    }
    sh.gpgAgent.set(key.fingerprint, {phrase: secret, until: sh.clock + CACHE});
    return Object.assign({}, key, {
        primary: Object.assign({}, key.primary, {secret: primary}),
        sub: key.sub ? Object.assign({}, key.sub, {secret: unlock(key.sub, secret)}) : null,
    });
}

const fsReason = (e) => {
    if (!(e instanceof FsError)) {
        throw e;
    }
    return ERRORS[e.code];
};

/**
 * The content of an input file, or of the standard input without a name.
 *
 * @param {Object} run
 * @param {string|undefined} path
 * @param {string} action such as "verify signatures"
 * @returns {string}
 */
export const input = (run, path, action) => {
    const {ctx, sh} = run.io;
    if (path === undefined || path === '-') {
        return ctx.stdin;
    }
    try {
        return ctx.vfs.readFile(path, sh.cwd);
    } catch (e) {
        const reason = fsReason(e);
        throw new Failure(`gpg: can't open '${path}': ${reason}\ngpg: ${action} failed: ${reason}\n`, 2);
    }
};

/**
 * Another name when the file exists and may not be replaced.
 *
 * @param {Object} run
 * @param {string} wanted
 * @param {string} action
 */
function* freeName(run, wanted, action) {
    const {ctx, sh} = run.io;
    const exists = () => new Failure(`gpg: ${action} failed: File exists\n`, 2);
    let path = wanted;
    while (ctx.vfs.exists(path, sh.cwd) && !run.o.yes) {
        if (silent(run)) {
            throw exists();
        }
        if (yield* confirmed(run, `File '${path}' exists. Overwrite? (y/N) `)) {
            break;
        }
        path = yield* ask(run, 'Enter new filename: ');
        if (!path) {
            throw exists();
        }
    }
    return path;
}

/**
 * Write the result: to --output, to the default file of the command, or to the standard output.
 *
 * @param {Object} run
 * @param {string|undefined} fallback default file name
 * @param {string} content
 * @param {string} action
 */
export function* output(run, fallback, content, action) {
    const {ctx, sh} = run.io;
    const wanted = run.o.output === undefined ? fallback : run.o.output;
    if (wanted === undefined || wanted === '-') {
        run.io.out(content);
        return;
    }
    const path = yield* freeName(run, wanted, action);
    try {
        ctx.vfs.writeFile(path, sh.cwd, content);
    } catch (e) {
        const reason = fsReason(e);
        throw new Failure(`gpg: can't create '${path}': ${reason}\ngpg: ${action} failed: ${reason}\n`, 2);
    }
}
