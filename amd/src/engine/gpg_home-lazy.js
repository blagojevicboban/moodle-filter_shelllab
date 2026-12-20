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
 * The GnuPG home folder: public keys, secret keys and which of them are ultimately trusted. The files hold OpenPGP
 * packets; their layout is simpler than that of a real gpg.
 *
 * @module     filter_shelllab/engine/gpg_home-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {utf8, bytesToText, concatBytes} from './sha1-lazy';
import {strftime} from './builtins_sys-lazy';
import {FsError, ERRORS} from './vfs-lazy';
import {Failure} from './openssl_io-lazy';
import {packets, readKeys, publicBlock, secretBlock} from './pgp-lazy';

export const DAYS_OF_NEW_KEY = 3 * 365 * 86400;

export const date = (seconds) => strftime(seconds, '%F');

/**
 * Does a name given on the command line mean this key? A key ID or fingerprint, an exact user ID after "=", or else a
 * part of the user ID.
 *
 * @param {Object} key
 * @param {string} name
 * @returns {boolean}
 */
export const matches = (key, name) => {
    const hex = name.replace(/^0x/i, '').replace(/\s/g, '').toUpperCase();
    if (/^([0-9A-F]{8}|[0-9A-F]{16}|[0-9A-F]{40})$/.test(hex)) {
        return [key, key.sub].some((k) => k && k.fingerprint.endsWith(hex));
    }
    if (name.startsWith('=')) {
        return key.uid === name.slice(1);
    }
    return key.uid.toLowerCase().includes(name.toLowerCase());
};

const fsFailure = (path, e) => {
    if (!(e instanceof FsError)) {
        throw e;
    }
    return new Failure(`gpg: can't access '${path}': ${ERRORS[e.code]}\n`, 2);
};

// The files of the folder, made on the first use.
const folderOf = (io, option) => {
    const {ctx, sh} = io;
    const vfs = ctx.vfs;
    const dir = option || sh.env.GNUPGHOME || `${sh.env.HOME}/.gnupg`;
    const path = (name) => `${dir}/${name}`;
    const exists = (p) => vfs.exists(p, sh.cwd);
    const files = {
        dir,
        path,
        exists: (name) => exists(path(name)),
        read: (name) => (exists(path(name)) ? vfs.readFile(path(name), sh.cwd) : ''),
        write(name, content, mode = 0o600) {
            vfs.writeFile(path(name), sh.cwd, content).mode = mode;
        },
        remove: (name) => vfs.unlink(path(name), sh.cwd),
    };
    const folder = (p) => {
        if (exists(p)) {
            return false;
        }
        vfs.mkdir(p, sh.cwd, 0o700);
        return true;
    };
    try {
        if (folder(dir)) {
            io.err(`gpg: directory '${dir}' created\n`);
        }
        folder(path('private-keys-v1.d'));
        if (!files.exists('pubring.kbx')) {
            files.write('pubring.kbx', '', 0o644);
            io.err(`gpg: keybox '${path('pubring.kbx')}' created\n`);
        }
    } catch (e) {
        throw fsFailure(dir, e);
    }
    return files;
};

// The trust database: the fingerprints of the own keys, and whether it has to be checked again.
const trustOf = (io, files) => {
    const load = () => {
        const lines = files.read('trustdb.gpg').split('\n').filter((l) => l);
        return {ultimate: lines.filter((l) => l !== 'check'), check: lines.includes('check')};
    };
    const save = (t) => files.write('trustdb.gpg', t.ultimate.concat(t.check ? ['check'] : []).map((l) => `${l}\n`).join(''));
    const create = () => {
        if (!files.exists('trustdb.gpg')) {
            save({ultimate: [], check: false});
            io.err(`gpg: ${files.path('trustdb.gpg')}: trustdb created\n`);
        }
    };
    return {load, save, create};
};

const report = (io, keys) => {
    const ends = keys.map((k) => k.expires).filter((e) => e > io.sh.clock);
    io.err('gpg: checking the trustdb\ngpg: marginals needed: 3  completes needed: 1  trust model: pgp\n' +
        `gpg: depth: 0  valid: ${String(keys.length).padStart(3)}  signed:   0  trust: 0-, 0q, 0n, 0m, 0f, ` +
        `${keys.length}u\n`);
    if (ends.length) {
        io.err(`gpg: next trustdb check due at ${date(Math.min(...ends))}\n`);
    }
};

/**
 * Open (and on first use create) the home folder of gpg.
 *
 * @param {Object} io streams of the command
 * @param {string|undefined} option of --homedir
 * @returns {Object}
 */
export const openHome = (io, option) => {
    const files = folderOf(io, option);
    const trust = trustOf(io, files);
    const ring = (content) => (content ? readKeys(packets(utf8(content))).keys : []);
    const secretName = (key) => `private-keys-v1.d/${key.fingerprint}.key`;
    const home = {
        dir: files.dir,
        pubring: files.path('pubring.kbx'),
        trustdb: trust.create,
        keys: () => ring(files.read('pubring.kbx')),
        hasSecret: (key) => files.exists(secretName(key)),
        secret: (key) => ring(files.read(secretName(key)))[0] || null,
        saveKeys: (keys) => files.write('pubring.kbx', bytesToText(concatBytes(keys.map(publicBlock))), 0o644),
        saveSecret: (key, phrase) => files.write(secretName(key), bytesToText(secretBlock(io.sh, key, phrase))),
        removeSecret: (key) => files.remove(secretName(key)),
        isUltimate: (key) => trust.load().ultimate.includes(key.fingerprint),
        setUltimate(key, value) {
            trust.create();
            const t = trust.load();
            const others = t.ultimate.filter((f) => f !== key.fingerprint);
            if (value || others.length !== t.ultimate.length) {
                trust.save({ultimate: value ? others.concat([key.fingerprint]) : others, check: true});
            }
        },
        /** The messages of a check of the trust database, after the own keys changed. */
        checkTrust() {
            trust.create();
            const t = trust.load();
            if (t.check) {
                trust.save({ultimate: t.ultimate, check: false});
                report(io, home.keys().filter((k) => t.ultimate.includes(k.fingerprint)));
            }
        },
        expired: (key) => key.expires > 0 && key.expires <= io.sh.clock,
        validity(key) {
            if (home.expired(key)) {
                return '[ expired]';
            }
            return home.isUltimate(key) ? '[ultimate]' : '[ unknown]';
        },
    };
    return home;
};

/**
 * The fingerprint in groups of four digits.
 *
 * @param {string} fpr
 * @returns {string}
 */
export const grouped = (fpr) => {
    const groups = fpr.match(/.{4}/g);
    return `${groups.slice(0, 5).join(' ')}  ${groups.slice(5).join(' ')}`;
};

const ALGORITHMS = {'22': 'ed25519', '18': 'cv25519'};

export const algorithm = (k) => ALGORITHMS[k.algorithm];

const expiry = (expires, now) => {
    if (!expires) {
        return '';
    }
    return ` [${expires <= now ? 'expired' : 'expires'}: ${date(expires)}]`;
};

/**
 * One key of a listing.
 *
 * @param {Object} io
 * @param {Object} home
 * @param {Object} key
 * @param {Object} o options: secret, long, spaced (fingerprint), unmarked (no validity)
 * @returns {string}
 */
export const keyLines = (io, home, key, o) => {
    const name = (k, id) => (o.long ? `${algorithm(k)}/${id}` : algorithm(k));
    const now = io.sh.clock;
    const mark = o.unmarked ? '          ' : home.validity(key);
    let out = `${o.secret ? 'sec' : 'pub'}   ${name(key.primary, key.id)} ${date(key.primary.created)} [SC]` +
        `${expiry(key.expires, now)}\n`;
    out += `      ${o.spaced ? grouped(key.fingerprint) : key.fingerprint}\n`;
    out += `uid ${' '.repeat(o.long ? 16 : 10)}${mark} ${key.uid}\n`;
    if (key.sub) {
        out += `${o.secret ? 'ssb' : 'sub'}   ${name(key.sub, key.sub.id)} ${date(key.sub.created)} [E]` +
            `${expiry(key.sub.expires, now)}\n`;
    }
    return `${out}\n`;
};
