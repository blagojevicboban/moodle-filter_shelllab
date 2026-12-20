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
 * The sudo policy of the machine: the files, the permission check of sudo, "sudo -l" and visudo (sudo 1.9.15).
 *
 * @module     filter_shelllab/engine/builtins_sudo-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {normalizePath} from './vfs-lazy';
import {SUDOERS, SUDOERS_DIR, loadPolicy, parseSudoers, rulesFor, decide, listLines, errorText, isIncluded} from './sudoers-lazy';
import {openEditor} from './builtins_users-lazy';

const DEFAULT_SUDOERS = '#\n# This file MUST be edited with the \'visudo\' command as root.\n#\nDefaults\tenv_reset\n\n' +
    'root\tALL=(ALL:ALL) ALL\n%sudo\tALL=(ALL:ALL) ALL\n\n@includedir /etc/sudoers.d\n';

/** The file that lets the student use sudo, as the first account of an installed system may. */
const LAB_FILE = `${SUDOERS_DIR}/90-lab`;

const asRoot = (sh, fn) => {
    const saved = [sh.vfs.uid, sh.vfs.gid];
    sh.vfs.uid = 0;
    sh.vfs.gid = 0;
    try {
        return fn();
    } finally {
        [sh.vfs.uid, sh.vfs.gid] = saved;
    }
};

const nodeOf = (sh, path) => {
    try {
        return sh.vfs.lookup(path, '/', true).node || null;
    } catch (e) {
        return null;
    }
};

/**
 * Create /etc/sudoers and /etc/sudoers.d.
 *
 * @param {Object} sh
 */
export const setupSudoers = (sh) => asRoot(sh, () => {
    const vfs = sh.vfs;
    if (!vfs.exists(SUDOERS_DIR, '/')) {
        vfs.mkdir(SUDOERS_DIR, '/', 0o755);
    }
    const files = [[SUDOERS, DEFAULT_SUDOERS]];
    if (sh.user !== 'root') {
        files.push([LAB_FILE, `${sh.user} ALL=(ALL:ALL) NOPASSWD: ALL\n`]);
    }
    for (const [path, text] of files) {
        const node = vfs.writeFile(path, '/', '');
        vfs.setSystemContent(node, text);
        node.mode = 0o440;
    }
});

/**
 * The policy as it is in the files now.
 *
 * @param {Object} sh
 * @returns {Object}
 */
const policyOf = (sh) => asRoot(sh, () => loadPolicy({
    read: (path) => {
        const node = nodeOf(sh, path);
        // A file that everybody may change is not trusted.
        return node && node.type === 'file' && !(node.mode & 0o002) ? node.content : null;
    },
    list: (dir) => {
        const node = nodeOf(sh, dir);
        return node && node.type === 'dir' ? [...node.children.keys()] : [];
    },
}));

const identity = (sh, user) => {
    const u = sh.users[user];
    return {user, host: sh.hostname, groups: [sh.groupName(u.gid), ...(u.groups || [])]};
};

const defaultsText = (policy, user, host) => (policy.defaults.length
    ? `Matching Defaults entries for ${user} on ${host}:\n    ${policy.defaults.join(', ')}\n\n` : '');

/**
 * The path of a command as a rule names it.
 *
 * @param {Object} sh
 * @param {string[]} argv
 * @returns {{path: string, args: string[], builtin: boolean, name: string}|null} null when there is no such command
 */
export const resolveCommand = (sh, argv) => {
    const [name, ...args] = argv;
    const known = (n) => Boolean(sh.commands[n] || sh.builtinTable[n]);
    if (name.includes('/')) {
        const path = normalizePath(name, sh.cwd);
        const system = /^\/(usr\/)?s?bin\/([^/]+)$/.exec(path);
        if (system && known(system[2]) && !nodeOf(sh, path)) {
            return {path, args, builtin: true, name: system[2]};
        }
        return {path, args, builtin: false, name};
    }
    if (known(name)) {
        return {path: `/usr/bin/${name}`, args, builtin: true, name};
    }
    const found = sh.findInPath(name);
    return found ? {path: found, args, builtin: false, name: found} : null;
};

/**
 * May the current user run a command as another user? Messages go to ctx.
 *
 * @param {Object} ctx
 * @param {string} target
 * @param {Object} command result of resolveCommand
 * @returns {boolean}
 */
export const authorize = (ctx, target, command) => {
    const sh = ctx.shell;
    if (sh.vfs.uid === 0) {
        return true;
    }
    const user = sh.userName(sh.vfs.uid);
    const policy = policyOf(sh);
    policy.errors.forEach((error) => ctx.err(errorText(error)));
    const verdict = decide(policy, identity(sh, user), Object.assign({runas: target}, command));
    if (!verdict.listed) {
        ctx.err(`${user} is not in the sudoers file.\n`);
    } else if (!verdict.allowed) {
        ctx.err(`Sorry, user ${user} is not allowed to execute '${[command.path, ...command.args].join(' ')}' ` +
            `as ${target} on ${sh.hostname}.\n`);
    }
    return verdict.allowed;
};

/**
 * "sudo -l [-U user] [command]".
 *
 * @param {Object} ctx
 * @param {string|null} other the user of -U
 * @param {string[]} argv
 * @returns {number}
 */
export const sudoList = (ctx, other, argv) => {
    const sh = ctx.shell;
    const me = sh.userName(sh.vfs.uid);
    const user = other ?? me;
    if (!sh.users[user]) {
        ctx.err(`sudo: unknown user ${user}\n`);
        return 1;
    }
    const policy = policyOf(sh);
    policy.errors.forEach((error) => ctx.err(errorText(error)));
    const everything = {runas: 'root', path: '/', args: [], builtin: false};
    if (user !== me && sh.vfs.uid !== 0 && !decide(policy, identity(sh, me), everything).allowed) {
        ctx.err(`Sorry, user ${me} is not allowed to execute 'list' as ${user} on ${sh.hostname}.\n`);
        return 1;
    }
    const rules = rulesFor(policy, identity(sh, user));
    if (!rules.length) {
        if (other === null) {
            ctx.err(`Sorry, user ${user} may not run sudo on ${sh.hostname}.\n`);
            return 1;
        }
        ctx.out(`User ${user} is not allowed to run sudo on ${sh.hostname}.\n`);
        return 0;
    }
    if (argv.length) {
        const command = resolveCommand(sh, argv);
        if (!command || !decide(policy, identity(sh, user), Object.assign({runas: 'root'}, command)).allowed) {
            return 1;
        }
        ctx.out(`${[command.path, ...command.args].join(' ')}\n`);
        return 0;
    }
    ctx.out(`${defaultsText(policy, user, sh.hostname)}User ${user} may run the following commands on ${sh.hostname}:\n` +
        listLines(policy, rules).map((line) => `    ${line}\n`).join(''));
    return 0;
};

/**
 * Check the syntax (visudo -c) and, for the files of the system, the permissions.
 *
 * @param {Object} ctx
 * @param {string|null} file
 * @returns {number}
 */
const check = (ctx, file) => {
    const sh = ctx.shell;
    if (file !== null) {
        const node = nodeOf(sh, normalizePath(file, sh.cwd));
        if (!node || node.type !== 'file') {
            ctx.err(`visudo: unable to open ${file}: No such file or directory\n`);
            return 1;
        }
        const {errors} = parseSudoers(node.content, file);
        errors.forEach((error) => ctx.err(errorText(error)));
        if (!errors.length) {
            ctx.out(`${file}: parsed OK\n`);
        }
        return errors.length ? 1 : 0;
    }
    const paths = [SUDOERS];
    const dir = nodeOf(sh, SUDOERS_DIR);
    if (dir) {
        [...dir.children.keys()].filter(isIncluded).sort().forEach((n) => paths.push(`${SUDOERS_DIR}/${n}`));
    }
    let code = 0;
    for (const path of paths) {
        const node = nodeOf(sh, path);
        if (!node || node.type !== 'file') {
            continue;
        }
        const {errors} = parseSudoers(node.content, path);
        errors.forEach((error) => ctx.err(errorText(error)));
        if (errors.length) {
            code = 1;
        } else if ((node.mode & 0o777) !== 0o440) {
            ctx.err(`${path}: bad permissions, should be mode 0440\n`);
            code = 1;
        } else {
            ctx.out(`${path}: parsed OK\n`);
        }
    }
    return code;
};

const visudo = (ctx) => {
    const sh = ctx.shell;
    let file = null;
    let checking = false;
    const args = ctx.args.slice();
    while (args.length) {
        const a = args.shift();
        if (a === '-c' || a === '--check') {
            checking = true;
        } else if (a === '-f' || a === '--file') {
            file = args.shift() ?? null;
        } else {
            ctx.err('usage: visudo [-c] [-f sudoers]\n');
            return 1;
        }
    }
    if (sh.vfs.uid !== 0) {
        ctx.err(`visudo: ${file ?? SUDOERS}: Permission denied\n`);
        return 1;
    }
    if (checking) {
        return check(ctx, file);
    }
    const code = openEditor(Object.assign({}, ctx, {args: [file ?? SUDOERS]}), 'visudo');
    if (code === 0) {
        sh.visudoPath = sh.pendingEdit.path;
    }
    return code;
};

/**
 * A file with a syntax error is not saved by visudo.
 *
 * @param {Object} sh
 * @param {string} path
 * @param {string} content
 * @returns {string|null} the errors, or null
 */
export const visudoError = (sh, path, content) => {
    if (sh.visudoPath !== path) {
        return null;
    }
    const {errors} = parseSudoers(content, path);
    return errors.length ? errors.map(errorText).join('').trimEnd() : null;
};

export const sudoCommands = {visudo};
