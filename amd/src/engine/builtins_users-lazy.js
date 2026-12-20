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
 * Accounts (useradd, userdel, groupadd, groupdel, usermod, passwd), the manual (man, help, whatis) and the editor
 * commands (nano, edit, vi) that open the editor of the terminal.
 *
 * @module     filter_shelllab/engine/builtins_users-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-nested-ternary */

import {FsError, ERRORS, normalizePath} from './vfs-lazy';

/** Usage line of every command that has a manual entry; the description is the lang string man_<name>. */
export const SYNOPSIS = {
    alias: 'alias [name[=value] ...]', awk: "awk [-F fs] [-v var=value] 'program' [file ...]",
    basename: 'basename NAME [SUFFIX]', bash: 'bash [-c command] [-x] [-e] [script [args ...]]', cat: 'cat [-nbEA] [FILE]...',
    bc: 'bc [-l] [-q] [FILE]...', base64: 'base64 [-d] [-i] [-w COLS] [FILE]',
    md5sum: 'md5sum [-b] [-c] [--tag] [FILE]...', sha1sum: 'sha1sum [-b] [-c] [--tag] [FILE]...',
    sha256sum: 'sha256sum [-b] [-c] [--tag] [FILE]...', xxd: 'xxd [-p] [-r] [-b] [-c N] [-g N] [-l N] [-s N] [IN [OUT]]',
    openssl: 'openssl command [options]  (openssl help lists the commands)',
    gpg: 'gpg [options] --command [file]  (gpg --help lists the commands)',
    od: 'od [-cxbdov] [-A RADIX] [-t TYPE] [-j N] [-N N] [FILE]...',
    cd: 'cd [dir]', chgrp: 'chgrp [-R] GROUP FILE...', chmod: 'chmod [-R] MODE FILE...', chown: 'chown [-R] OWNER[:GROUP] FILE...',
    clear: 'clear', cp: 'cp [-r] [-a] [-p] [-v] [-n] [-i] [-u] SOURCE... DEST', cut: 'cut -d DELIM -f LIST | -c LIST [FILE]...',
    date: 'date [+FORMAT] [-d @SECONDS]', diff: 'diff [-u] [-q] [-i] [-r] FILE1 FILE2', dirname: 'dirname NAME...',
    du: 'du [-s] [-h] [-a] [-c] [FILE]...', echo: 'echo [-n] [-e] [string ...]', env: 'env [NAME=VALUE]... [COMMAND [ARG]...]',
    exit: 'exit [n]',
    getfacl: 'getfacl [-aceEsRLPpndvh] FILE...',
    find: 'find [PATH...] [-name PATTERN] [-type f|d|l] [-size N] [-maxdepth N] [-exec COMMAND {} ;] [-delete]',
    gh: 'gh <issue|pr|run|workflow|api> <command> [flags]  (gh issue create -t TITLE, gh pr create, gh pr merge N, gh run list)',
    su: 'su [-] [-c COMMAND] [USER]',
    git: 'git <command> [<args>]', grep: 'grep [-ivnclorwxEF] [--color] PATTERN [FILE]...', groupadd: 'groupadd GROUP',
    groupdel: 'groupdel GROUP', groups: 'groups [USER]...', head: 'head [-n N] [-c N] [FILE]...', help: 'help [command]',
    history: 'history [-c]', hostname: 'hostname',
    journalctl: 'journalctl [-u UNIT] [-n N] [-p err] [-r]', nginx: 'nginx -t',
    lsblk: 'lsblk [-f] [DEVICE...]', blkid: 'blkid [DEVICE...]', fdisk: 'fdisk -l [DISK] | fdisk DISK',
    mkfs: 'mkfs -t ext4|vfat DEVICE', 'mkfs.ext4': 'mkfs.ext4 [-F] [-q] [-L LABEL] DEVICE',
    'mkfs.vfat': 'mkfs.vfat [-F 32] [-n LABEL] DEVICE', mount: 'mount [-a] [-t TYPE] [-o ro] [DEVICE|DIR] [DIR]',
    umount: 'umount DIR|DEVICE...', df: 'df [-h] [-T] [FILE]...', mkswap: 'mkswap [-L LABEL] DEVICE',
    swapon: 'swapon [-a] [-v] [-s] [--show] [DEVICE...]', swapoff: 'swapoff [-a] [-v] DEVICE...',
    apt: 'apt update|install|remove|purge|autoremove|upgrade|list|search|show [-y] [PACKAGE...]',
    'apt-get': 'apt-get update|install|remove|purge|autoremove|upgrade [-y] [PACKAGE...]',
    dpkg: 'dpkg -l [PATTERN] | -L PACKAGE | -s PACKAGE | -S PATH', cowsay: 'cowsay [MESSAGE]', hello: 'hello [-g TEXT]',
    crontab: 'crontab [-u USER] FILE | -l | -e | -r',
    free: 'free [-h|-m|-g]', lscpu: 'lscpu', ip: 'ip [-br] [-4] address|link|route [show]', ping: 'ping [-c COUNT] HOST',
    systemctl: 'systemctl status|start|stop|restart|reload|enable|disable|is-active|is-enabled [--now] UNIT...',
    id: 'id [-u] [-g] [-G] [-n] [USER]', kill: 'kill [-SIGNAL] PID...',
    ln: 'ln [-s] [-f] [-v] TARGET [LINK_NAME]', ls: 'ls [-alhdR1F] [--color[=WHEN]] [FILE]...',
    man: 'man COMMAND', mkdir: 'mkdir [-p] [-v] [-m MODE] DIRECTORY...', mv: 'mv [-v] [-n] [-i] [-f] SOURCE... DEST',
    nano: 'nano FILE', nl: 'nl [-b a|t] [-w N] [-s SEP] [FILE]...', passwd: 'passwd [USER]', printenv: 'printenv [NAME]...',
    printf: 'printf FORMAT [ARGUMENT]...', ps: 'ps', pwd: 'pwd', quota: 'quota [-u|-g] [-v] [-s] [-q] [NAME...]',
    repquota: 'repquota [-u] [-g] [-v] [-s] -a|FILESYSTEM',
    setquota: 'setquota [-u|-g] NAME BSOFT BHARD ISOFT IHARD -a|FILESYSTEM', read: 'read [-r] [-p prompt] [name ...]',
    readlink: 'readlink [-f] FILE...', realpath: 'realpath FILE...', rev: 'rev [FILE]...', rm: 'rm [-r] [-f] [-v] [-i] FILE...',
    rmdir: 'rmdir [-p] [-v] DIRECTORY...', sed: "sed [-n] [-E] [-i[SUFFIX]] [-e] 'script' [FILE]...",
    rsync: 'rsync [-arlptunviq] [--delete] [--exclude=PATTERN] SRC... DEST',
    seq: 'seq [-s SEP] [-w] [FIRST [INCREMENT]] LAST', set: 'set [-euxC] [-o option] [--] [arg ...]', sleep: 'sleep NUMBER',
    sort: 'sort [-rnufhV] [-k KEY] [-t SEP] [-o FILE] [FILE]...', source: 'source FILE [ARGS]',
    setfacl: 'setfacl [-bkndRLP] {-m|-M|-x|-X ACL ...} FILE...',
    stat: 'stat [-L] [-c FORMAT] FILE...',
    sudo: 'sudo [-u USER] COMMAND [ARG]... | sudo -l [-U USER]', visudo: 'visudo [-c] [-f FILE]',
    tail: 'tail [-n [+]N] [-c [+]N] [FILE]...', tar: 'tar -c|-x|-t [-v] [-z] [-g SNAPSHOT] -f ARCHIVE [-C DIR] [FILE]...',
    tee: 'tee [-a] [FILE]...', test: 'test EXPRESSION | [ EXPRESSION ]', touch: 'touch [-c] FILE...',
    tr: 'tr [-d] [-s] [-c] SET1 [SET2]', tree: 'tree [-a] [-d] [-L LEVEL] [DIR]...', type: 'type [-t] name ...',
    uname: 'uname [-asnrvm]', uniq: 'uniq [-c] [-d] [-u] [-i] [INPUT [OUTPUT]]', unset: 'unset [-f] [-v] name ...',
    useradd: 'useradd [-m] [-s SHELL] [-G GROUP[,GROUP...]] [-d HOME] USER', userdel: 'userdel [-r] USER',
    usermod: 'usermod [-a] [-G GROUP[,GROUP...]] [-s SHELL] USER', wc: 'wc [-lwcm] [FILE]...', which: 'which COMMAND...',
    whoami: 'whoami', who: 'who [-H] [-b] [-q]', w: 'w [-h] [USER]', last: 'last [-n N] [NAME|TTY]...',
};
// The name export is a reserved word, so it is added outside the literal.
SYNOPSIS.export = 'export [-n] [name[=value] ...]';

/** Shell builtins listed by help without arguments. */
const HELP_TOPICS = ['alias', 'cd', 'echo', 'exit', 'export', 'help', 'history', 'printf', 'pwd', 'read', 'set', 'source',
    'test', 'type', 'unset'];

const NAME_RE = /^[a-z_][a-z0-9_-]*[$]?$/;

/**
 * Write /etc/passwd and /etc/group from the account tables of the shell (as root).
 *
 * @param {Object} sh
 */
export const syncAccounts = (sh) => {
    const vfs = sh.vfs;
    const saved = [vfs.uid, vfs.gid];
    vfs.uid = 0;
    vfs.gid = 0;
    try {
        const passwd = Object.entries(sh.users).map(([name, u]) => {
            const gecos = name === 'root' || name === 'nobody' ? name : '';
            return `${name}:x:${u.uid}:${u.gid}:${gecos}:${u.home}:${u.shell}\n`;
        }).join('');
        const group = Object.entries(sh.groups).map(([name, gid]) => {
            const members = Object.keys(sh.users).filter((n) => (sh.users[n].groups || []).includes(name));
            return `${name}:x:${gid}:${members.join(',')}\n`;
        }).join('');
        for (const [path, text] of [['/etc/passwd', passwd], ['/etc/group', group]]) {
            const found = vfs.lookup(path, '/', true).node;
            const node = found && found.type === 'file' ? found : vfs.writeFile(path, '/', '');
            vfs.setSystemContent(node, text);
            node.mode = 0o644;
            node.uid = 0;
            node.gid = 0;
        }
    } finally {
        [vfs.uid, vfs.gid] = saved;
    }
};

/**
 * Is the command running as root (directly or through sudo)?
 *
 * @param {Object} sh
 * @returns {boolean}
 */
const isRoot = (sh) => sh.vfs.uid === 0;

/**
 * Message of a non-root account change, as useradd and friends print it.
 *
 * @param {Object} ctx
 * @param {string} cmd
 * @param {string} file
 * @returns {number}
 */
const denied = (ctx, cmd, file = '/etc/passwd') => {
    ctx.err(`${cmd}: Permission denied.\n${cmd}: cannot lock ${file}; try again later.\n`);
    return 1;
};

/**
 * Next free id from 1000 on.
 *
 * @param {number[]} used
 * @returns {number}
 */
const nextId = (used) => {
    let id = 1000;
    while (used.includes(id)) {
        id++;
    }
    return id;
};

/**
 * Split option arguments of the account commands (values may be attached: -s/bin/sh).
 *
 * @param {string[]} args
 * @param {string} withValue letters that take a value
 * @param {string} flags letters without value
 * @param {Object} long long names
 * @returns {{opts: Object, operands: string[], bad: string|null}}
 */
const options = (args, withValue, flags, long = {}) => {
    const opts = {};
    const operands = [];
    let bad = null;
    for (let i = 0; i < args.length; i++) {
        let a = args[i];
        if (a.startsWith('--')) {
            const [name, value] = a.split(/[=](.*)/s);
            if (!long[name]) {
                bad = bad || a;
                continue;
            }
            a = `-${long[name]}`;
            if (value !== undefined) {
                opts[long[name]] = value;
                continue;
            }
        }
        if (a.startsWith('-') && a.length > 1) {
            for (let k = 1; k < a.length; k++) {
                const c = a[k];
                if (withValue.includes(c)) {
                    opts[c] = k + 1 < a.length ? a.slice(k + 1) : args[++i];
                    break;
                }
                if (!flags.includes(c)) {
                    bad = bad || `-${c}`;
                    continue;
                }
                opts[c] = true;
            }
            continue;
        }
        operands.push(a);
    }
    return {opts, operands, bad};
};

/**
 * Ask the terminal to open its editor for a file (run() returns it as r.edit).
 *
 * @param {Object} ctx
 * @param {string} cmd
 * @returns {number}
 */
export const openEditor = (ctx, cmd) => {
    const sh = ctx.shell;
    const vfs = ctx.vfs;
    const names = ctx.args.filter((a) => !a.startsWith('-') && !a.startsWith('+'));
    if (names.length !== 1) {
        ctx.err(`${cmd}: ${sh.t('msg_editor_usage')}\n`);
        return 1;
    }
    if (!sh.tty) {
        ctx.err(`${cmd}: ${sh.t('msg_editor_terminal')}\n`);
        return 1;
    }
    const path = normalizePath(names[0], sh.cwd);
    let content = '';
    let readonly = false;
    try {
        const r = vfs.lookup(names[0], sh.cwd, true);
        if (r.node) {
            if (r.node.type === 'dir') {
                ctx.err(`${cmd}: ${names[0]}: ${ERRORS.EISDIR}\n`);
                return 1;
            }
            if (!vfs.can(r.node, 4)) {
                ctx.err(`${cmd}: ${names[0]}: ${ERRORS.EACCES}\n`);
                return 1;
            }
            content = r.node.content;
            readonly = !vfs.can(r.node, 2);
        } else if (!vfs.can(r.parent, 2)) {
            readonly = true;
        }
    } catch (e) {
        if (!(e instanceof FsError)) {
            throw e;
        }
        ctx.err(`${cmd}: ${names[0]}: ${ERRORS[e.code]}\n`);
        return 1;
    }
    sh.visudoPath = null;
    sh.pendingEdit = {path, content, readonly, name: names[0], uid: vfs.uid};
    return 0;
};

/**
 * The account and manual commands.
 *
 * @returns {Object}
 */
export const userCommands = {
    useradd: (ctx) => {
        const sh = ctx.shell;
        const {opts, operands, bad} = options(ctx.args, 'sGdugc', 'mMN', {'--create-home': 'm', '--shell': 's',
            '--groups': 'G', '--home-dir': 'd', '--uid': 'u', '--gid': 'g', '--comment': 'c'});
        if (bad || operands.length !== 1) {
            if (bad) {
                const what = bad.startsWith('--') ? `unrecognized option '${bad}'` : `invalid option -- '${bad.slice(1)}'`;
                ctx.err(`useradd: ${what}\n`);
            }
            ctx.err('Usage: useradd [options] LOGIN\n');
            return 2;
        }
        const name = operands[0];
        if (!isRoot(sh)) {
            return denied(ctx, 'useradd');
        }
        if (!NAME_RE.test(name) || name.length > 32) {
            ctx.err(`useradd: invalid user name '${name}': use --badname to ignore\n`);
            return 3;
        }
        if (sh.users[name]) {
            ctx.err(`useradd: user '${name}' already exists\n`);
            return 9;
        }
        const extra = opts.G ? opts.G.split(',').filter((g) => g !== '') : [];
        for (const g of extra) {
            if (sh.groups[g] === undefined) {
                ctx.err(`useradd: group '${g}' does not exist\n`);
                return 6;
            }
        }
        if (opts.g && sh.groups[opts.g] === undefined && !/^\d+$/.test(opts.g)) {
            ctx.err(`useradd: group '${opts.g}' does not exist\n`);
            return 6;
        }
        if (sh.groups[name] !== undefined && !opts.g) {
            ctx.err(`useradd: group ${name} exists - if you want to add this user to that group, use -g.\n`);
            return 9;
        }
        const uid = opts.u ? Number(opts.u) : nextId(Object.values(sh.users).map((u) => u.uid));
        let gid;
        if (opts.g) {
            gid = /^\d+$/.test(opts.g) ? Number(opts.g) : sh.groups[opts.g];
        } else {
            const used = Object.values(sh.groups);
            gid = used.includes(uid) ? nextId(used) : uid;
            sh.groups[name] = gid;
        }
        const home = opts.d || `/home/${name}`;
        sh.users[name] = {uid, gid, home, shell: opts.s || '/bin/sh', groups: extra};
        if (opts.m) {
            const vfs = sh.vfs;
            if (vfs.exists(home, '/')) {
                ctx.err(`useradd: warning: the home directory ${home} already exists.\nuseradd: Not copying any file from ` +
                    'skel directory into it.\n');
            } else {
                try {
                    const node = vfs.mkdir(home, '/', 0o750);
                    node.mode = 0o750;
                    node.uid = uid;
                    node.gid = gid;
                } catch (e) {
                    if (!(e instanceof FsError)) {
                        throw e;
                    }
                    ctx.err(`useradd: cannot create directory ${home}\n`);
                    return 12;
                }
            }
        }
        syncAccounts(sh);
        return 0;
    },

    userdel: (ctx) => {
        const sh = ctx.shell;
        const {opts, operands, bad} = options(ctx.args, '', 'rf', {'--remove': 'r', '--force': 'f'});
        if (bad || operands.length !== 1) {
            ctx.err('Usage: userdel [options] LOGIN\n');
            return 2;
        }
        const name = operands[0];
        if (!isRoot(sh)) {
            return denied(ctx, 'userdel');
        }
        const u = sh.users[name];
        if (!u) {
            ctx.err(`userdel: user '${name}' does not exist\n`);
            return 6;
        }
        if (name === sh.user || name === 'root') {
            ctx.err(`userdel: user ${name} is currently used by process 1\n`);
            return 8;
        }
        delete sh.users[name];
        const groupName = sh.groupName(u.gid);
        const stillUsed = Object.values(sh.users).some((x) => x.gid === u.gid);
        if (groupName === name && !stillUsed) {
            delete sh.groups[name];
        }
        if (opts.r) {
            const vfs = sh.vfs;
            try {
                const r = vfs.lookup(u.home, '/', false);
                if (r.node && r.node.type === 'dir') {
                    vfs.detach(r.parent, r.name);
                } else {
                    ctx.err(`userdel: ${name} home directory (${u.home}) not found\n`);
                }
            } catch (e) {
                if (!(e instanceof FsError)) {
                    throw e;
                }
                ctx.err(`userdel: ${name} home directory (${u.home}) not found\n`);
            }
        }
        syncAccounts(sh);
        return 0;
    },

    groupadd: (ctx) => {
        const sh = ctx.shell;
        const {opts, operands, bad} = options(ctx.args, 'g', 'fr', {'--gid': 'g', '--force': 'f', '--system': 'r'});
        if (bad || operands.length !== 1) {
            ctx.err('Usage: groupadd [options] GROUP\n');
            return 2;
        }
        const name = operands[0];
        if (!isRoot(sh)) {
            return denied(ctx, 'groupadd', '/etc/group');
        }
        if (!NAME_RE.test(name)) {
            ctx.err(`groupadd: '${name}' is not a valid group name\n`);
            return 3;
        }
        if (sh.groups[name] !== undefined) {
            if (opts.f) {
                return 0;
            }
            ctx.err(`groupadd: group '${name}' already exists\n`);
            return 9;
        }
        const used = [...Object.values(sh.groups), ...Object.values(sh.users).map((u) => u.uid)];
        sh.groups[name] = opts.g ? Number(opts.g) : nextId(used);
        syncAccounts(sh);
        return 0;
    },

    groupdel: (ctx) => {
        const sh = ctx.shell;
        if (ctx.args.length !== 1) {
            ctx.err('Usage: groupdel [options] GROUP\n');
            return 2;
        }
        const name = ctx.args[0];
        if (!isRoot(sh)) {
            return denied(ctx, 'groupdel', '/etc/group');
        }
        if (sh.groups[name] === undefined) {
            ctx.err(`groupdel: group '${name}' does not exist\n`);
            return 6;
        }
        const primary = Object.keys(sh.users).find((n) => sh.users[n].gid === sh.groups[name]);
        if (primary) {
            ctx.err(`groupdel: cannot remove the primary group of user '${primary}'\n`);
            return 8;
        }
        delete sh.groups[name];
        for (const u of Object.values(sh.users)) {
            u.groups = (u.groups || []).filter((g) => g !== name);
        }
        syncAccounts(sh);
        return 0;
    },

    usermod: (ctx) => {
        const sh = ctx.shell;
        const {opts, operands, bad} = options(ctx.args, 'Gsdgl', 'aLU', {'--append': 'a', '--groups': 'G', '--shell': 's',
            '--home': 'd', '--gid': 'g', '--lock': 'L', '--unlock': 'U', '--login': 'l'});
        if (bad || operands.length !== 1) {
            ctx.err('Usage: usermod [options] LOGIN\n');
            return 2;
        }
        if (opts.a && !opts.G) {
            ctx.err('usermod: -a flag is only allowed with the -G flag\nUsage: usermod [options] LOGIN\n');
            return 2;
        }
        const name = operands[0];
        if (!isRoot(sh)) {
            return denied(ctx, 'usermod');
        }
        const u = sh.users[name];
        if (!u) {
            ctx.err(`usermod: user '${name}' does not exist\n`);
            return 6;
        }
        if (opts.G !== undefined) {
            const list = opts.G.split(',').filter((g) => g !== '');
            for (const g of list) {
                if (sh.groups[g] === undefined) {
                    ctx.err(`usermod: group '${g}' does not exist\n`);
                    return 6;
                }
            }
            u.groups = opts.a ? [...new Set([...(u.groups || []), ...list])] : list;
        }
        if (opts.g !== undefined) {
            const gid = /^\d+$/.test(opts.g) ? Number(opts.g) : sh.groups[opts.g];
            if (gid === undefined) {
                ctx.err(`usermod: group '${opts.g}' does not exist\n`);
                return 6;
            }
            u.gid = gid;
        }
        if (opts.s) {
            u.shell = opts.s;
        }
        if (opts.d) {
            u.home = normalizePath(opts.d);
        }
        if (opts.L) {
            u.locked = true;
        }
        if (opts.U) {
            u.locked = false;
        }
        if (opts.l) {
            if (sh.users[opts.l]) {
                ctx.err(`usermod: user '${opts.l}' already exists\n`);
                return 9;
            }
            sh.users[opts.l] = u;
            delete sh.users[name];
        }
        syncAccounts(sh);
        return 0;
    },

    passwd: (ctx) => {
        const sh = ctx.shell;
        const args = ctx.args.filter((a) => !a.startsWith('-'));
        const me = sh.userName(sh.vfs.uid);
        const name = args[0] ?? me;
        if (!sh.users[name]) {
            ctx.err(`passwd: user '${name}' does not exist\n`);
            return 1;
        }
        if (name !== me && !isRoot(sh)) {
            ctx.err(`passwd: You may not view or modify password information for ${name}.\n`);
            return 1;
        }
        if (ctx.args.includes('-S')) {
            const u = sh.users[name];
            ctx.out(`${name} ${u.locked ? 'L' : (u.password ? 'P' : 'NP')} 01/01/2026 0 99999 7 -1\n`);
            return 0;
        }
        if (ctx.args.includes('-l') || ctx.args.includes('-u')) {
            if (!isRoot(sh)) {
                ctx.err('passwd: Permission denied.\n');
                return 1;
            }
            sh.users[name].locked = ctx.args.includes('-l');
            ctx.out(`passwd: password changed.\n`);
            return 0;
        }
        // The password itself is not read: ShellLab only simulates the change.
        sh.users[name].password = true;
        ctx.err(`${name === me && !isRoot(sh) ? 'Changing password for ' + name + '.\nCurrent password: \n' : ''}` +
            'New password: \nRetype new password: \n');
        ctx.out('passwd: password updated successfully\n');
        return 0;
    },

    man: (ctx) => {
        const sh = ctx.shell;
        const names = ctx.args.filter((a) => !a.startsWith('-') && !/^\d$/.test(a));
        if (!names.length) {
            ctx.err('What manual page do you want?\nFor example, try \'man man\'.\n');
            return 1;
        }
        let code = 0;
        for (const name of names) {
            if (!SYNOPSIS[name]) {
                ctx.err(`No manual entry for ${name}\n`);
                code = 16;
                continue;
            }
            ctx.out(`${name.toUpperCase()}(1)\n\n${sh.t('man_name')}\n    ${name} - ${sh.t(`man_${name}`)}\n\n` +
                `${sh.t('man_synopsis')}\n    ${SYNOPSIS[name]}\n\n`);
        }
        return code;
    },

    whatis: (ctx) => {
        const sh = ctx.shell;
        let code = 0;
        for (const name of ctx.args) {
            if (!SYNOPSIS[name]) {
                ctx.err(`${name}: nothing appropriate.\n`);
                code = 16;
                continue;
            }
            ctx.out(`${name.padEnd(15)} (1)  - ${sh.t(`man_${name}`)}\n`);
        }
        return code;
    },

    help: (ctx) => {
        const sh = ctx.shell;
        const names = ctx.args.filter((a) => !a.startsWith('-'));
        if (!names.length) {
            ctx.out(`${sh.t('help_intro')}\n\n` + HELP_TOPICS.map((n) => ` ${SYNOPSIS[n]}\n`).join(''));
            return 0;
        }
        let code = 0;
        for (const name of names) {
            const builtin = sh.builtinTable[name] || name === 'help';
            if (!builtin || !SYNOPSIS[name]) {
                ctx.err(`${sh.prefix()}help: no help topics match \`${name}'.  Try \`help help' or \`man -k ${name}' or ` +
                    `\`info ${name}'.\n`);
                code = 1;
                continue;
            }
            ctx.out(`${name}: ${SYNOPSIS[name]}\n    ${sh.t(`man_${name}`)}\n`);
        }
        return code;
    },

    nano: (ctx) => openEditor(ctx, 'nano'),
    edit: (ctx) => openEditor(ctx, 'edit'),
    vi: (ctx) => openEditor(ctx, 'vi'),
    vim: (ctx) => openEditor(ctx, 'vim'),
};
