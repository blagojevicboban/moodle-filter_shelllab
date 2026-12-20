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
 * What the openssl commands share: options, files, pass phrases and the questions asked on the terminal.
 *
 * @module     filter_shelllab/engine/openssl_io-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {FsError, ERRORS} from './vfs-lazy';
import {findPrivate, decryptPrivate} from './rsa-lazy';
import {plainLines} from './builtins_text2-lazy';

/** A command that stops with a message. */
export class Failure extends Error {
    constructor(message, status = 1) {
        super(message);
        this.status = status;
    }
}

/**
 * The options of a command line: "-name" or "-name value".
 *
 * @param {string} cmd
 * @param {string[]} args
 * @param {string} flags names of the options without a value, separated by spaces
 * @param {string} valued names of the options with a value
 * @returns {{o: Object, list: Array, operands: string[]}}
 */
export const options = (cmd, args, flags, valued) => {
    const result = {o: {}, list: [], operands: []};
    const plain = flags.split(' ');
    const withValue = valued.split(' ');
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '-' || !a.startsWith('-')) {
            result.operands.push(a);
            continue;
        }
        const name = a.slice(a.startsWith('--') ? 2 : 1);
        let value = true;
        if (withValue.includes(name)) {
            if (i + 1 >= args.length) {
                throw new Failure(`${cmd}: Option -${name} needs a value\n${cmd}: Use -help for summary.\n`);
            }
            value = args[++i];
        } else if (!plain.includes(name)) {
            throw new Failure(`${cmd}: Unknown option: ${a}\n${cmd}: Use -help for summary.\n`);
        }
        result.o[name] = value;
        result.list.push([name, value]);
    }
    return result;
};

const fsReason = (e) => {
    if (!(e instanceof FsError)) {
        throw e;
    }
    return ERRORS[e.code];
};

/**
 * Files and streams of one openssl command.
 *
 * @param {Object} ctx
 * @returns {Object}
 */
export const streams = (ctx) => {
    const sh = ctx.shell;
    const io = {
        ctx,
        sh,
        out: (t) => ctx.out(t),
        err: (t) => ctx.err(t),
        /**
         * The text of a file, or of the standard input without a name.
         *
         * @param {string} [path]
         * @param {Function} [message] (path, reason) => error text
         * @returns {string}
         */
        read(path, message = (p, reason) => `Can't open "${p}" for reading, ${reason}\n`) {
            if (path === undefined) {
                return ctx.stdin;
            }
            try {
                return ctx.vfs.readFile(path, sh.cwd);
            } catch (e) {
                throw new Failure(message(path, fsReason(e)));
            }
        },
        /**
         * Write to a file, or to the standard output without a name.
         *
         * @param {string|undefined} path
         * @param {string} content
         * @param {boolean} [secret] a new file is readable by the owner only
         */
        write(path, content, secret = false) {
            if (path === undefined) {
                io.out(content);
                return;
            }
            try {
                const existed = ctx.vfs.exists(path, sh.cwd);
                const node = ctx.vfs.writeFile(path, sh.cwd, content);
                if (secret && !existed) {
                    node.mode = 0o600;
                }
            } catch (e) {
                throw new Failure(`Can't open "${path}" for writing, ${fsReason(e)}\n`);
            }
        },
    };
    return io;
};

/**
 * The pass phrase of a "pass:x", "file:x" or "env:x" argument.
 *
 * @param {Object} io
 * @param {string} source
 * @returns {string}
 */
export const passArgument = (io, source) => {
    const colon = source.indexOf(':');
    const kind = source.slice(0, colon);
    const value = source.slice(colon + 1);
    if (kind === 'pass') {
        return value;
    }
    if (kind === 'file') {
        return plainLines(io.read(value))[0] || '';
    }
    if (kind === 'env' && io.sh.env[value] !== undefined) {
        return io.sh.env[value];
    }
    if (source === 'stdin') {
        return plainLines(io.ctx.stdin)[0] || '';
    }
    throw new Failure(`Invalid password argument, starting with "${source.slice(0, 8)}"\n`);
};

const BAD_READ = 'bad password read\n';

/**
 * Ask for a pass phrase on the terminal.
 *
 * @param {string} prompt
 * @returns {string}
 */
export function* askSecret(prompt) {
    const answer = yield {prompt, secret: true};
    if (answer === null) {
        throw new Failure(BAD_READ);
    }
    return answer;
}

/**
 * Ask twice for a new pass phrase.
 *
 * @param {Object} io
 * @param {string} prompt
 * @param {number} minimum length
 * @returns {string}
 */
export function* newSecret(io, prompt, minimum) {
    const first = yield* askSecret(prompt);
    if (first.length < minimum) {
        throw new Failure(`You must type in ${minimum} to 1024 characters\n${BAD_READ}`);
    }
    const second = yield* askSecret(`Verifying - ${prompt}`);
    if (first !== second) {
        throw new Failure(`Verify failure\n${BAD_READ}`);
    }
    return first;
}

/**
 * Read a private key, asking for its pass phrase when it is encrypted and none was given.
 *
 * @param {Object} io
 * @param {string|undefined} path
 * @param {string|undefined} passin
 * @returns {Object} the key
 */
export function* privateKey(io, path, passin) {
    const name = path === undefined ? '<stdin>' : path;
    const found = findPrivate(io.read(path));
    if (found.key) {
        return found.key;
    }
    if (found.encrypted) {
        const phrase = passin === undefined ? yield* askSecret(`Enter pass phrase for ${name}:`) : passArgument(io, passin);
        const key = decryptPrivate(found.encrypted, phrase);
        if (key) {
            return key;
        }
        throw new Failure(`Could not read private key from ${name}\nmaybe wrong password\n`);
    }
    throw new Failure(`Could not read private key from ${name}\n`);
}

/**
 * Run a command that may ask questions. With the terminal as input the shell passes the next lines to it; otherwise
 * ordinary questions are answered by the input, and pass phrases cannot be read.
 *
 * @param {Object} ctx
 * @param {Function} program (io) => generator that yields {prompt, secret} and returns the exit status
 * @returns {number}
 */
export const drive = (ctx, program) => {
    const sh = ctx.shell;
    const io = streams(ctx);
    // The command keeps the rights it was started with (sudo) while it waits for the terminal.
    const owner = [ctx.vfs.uid, ctx.vfs.gid, ctx.vfs.groups];
    const generator = program(io);
    const step = (answer) => {
        const saved = [ctx.vfs.uid, ctx.vfs.gid, ctx.vfs.groups];
        [ctx.vfs.uid, ctx.vfs.gid, ctx.vfs.groups] = owner;
        try {
            return generator.next(answer);
        } catch (e) {
            if (!(e instanceof Failure)) {
                throw e;
            }
            io.err(e.message);
            return {done: true, value: e.status};
        } finally {
            [ctx.vfs.uid, ctx.vfs.gid, ctx.vfs.groups] = saved;
        }
    };
    let next = step();
    if (ctx.reader.terminal && !next.done) {
        const session = {
            prompt: next.value.prompt,
            input(line, sink) {
                io.out = sink;
                io.err = sink;
                const following = step(line);
                if (following.done) {
                    return {done: true, code: following.value};
                }
                session.prompt = following.value.prompt;
                return {done: false, code: 0};
            },
        };
        sh.session = session;
        return 0;
    }
    while (!next.done) {
        io.err(next.value.prompt);
        let line = null;
        if (!next.value.secret) {
            line = (ctx.reader.line() || '').replace(/\n$/, '');
        }
        next = step(line);
    }
    return next.value;
};
