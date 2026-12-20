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
 * The gpg command (GnuPG 2.4): keys, signatures and encryption with Ed25519 and cv25519.
 *
 * @module     filter_shelllab/engine/builtins_gpg-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {Failure, drive} from './openssl_io-lazy';
import {PgpError} from './pgp-lazy';
import {openHome} from './gpg_home-lazy';
import {parseArguments} from './gpg_options-lazy';
import {keyCommands} from './gpg_keys-lazy';
import {messageCommands} from './gpg_messages-lazy';

const VERSION = 'gpg (GnuPG) 2.4.4\nlibgcrypt 1.10.3\nCopyright (C) 2024 g10 Code GmbH\n' +
    'License GNU GPL-3.0-or-later <https://gnu.org/licenses/gpl.html>\n' +
    'This is free software: you are free to change and redistribute it.\n' +
    'There is NO WARRANTY, to the extent permitted by law.\n';

const HELP = 'ShellLab gpg: Ed25519 and cv25519 keys only.\n' +
    '--quick-gen-key --gen-key --list-keys --list-secret-keys --fingerprint --export --export-secret-keys --import\n' +
    '--delete-keys --delete-secret-keys --delete-secret-and-public-key\n' +
    '-s/--sign --clearsign -b/--detach-sign --verify -e/--encrypt -d/--decrypt -c/--symmetric\n' +
    '-a -o FILE -r NAME -u NAME --batch --yes --passphrase TEXT --trust-model always --keyid-format long\n';

const commands = Object.assign({}, keyCommands, messageCommands);

/**
 * One run of gpg.
 *
 * @param {Object} io
 * @param {string[]} args
 * @returns {number} exit status
 */
function* program(io, args) {
    const run = parseArguments(args);
    if (run.command === 'version' || run.command === 'help') {
        io.out(run.command === 'version' ? VERSION : HELP);
        return 0;
    }
    run.io = io;
    run.home = openHome(io, run.o.homedir);
    if (!run.command) {
        io.err('gpg: WARNING: no command supplied.  Trying to guess what you mean ...\n');
        run.command = 'decrypt';
    }
    try {
        return yield* commands[run.command](run);
    } catch (e) {
        if (!(e instanceof PgpError)) {
            throw e;
        }
        throw new Failure(`gpg: ${e.message}\n`, 2);
    }
}

export const gpgCommands = {gpg: (ctx) => drive(ctx, (io) => program(io, ctx.args))};
