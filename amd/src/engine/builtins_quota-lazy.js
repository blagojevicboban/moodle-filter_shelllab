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
 * quota, setquota and repquota like the quota-tools 4.06 of Linux on an ext4 file system with quotas.
 *
 * @module     filter_shelllab/engine/builtins_quota-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {QUOTA_DEVICE, QUOTA_KINDS} from './quota-lazy';
import {getopt} from './common-lazy';

const BUGS = 'Bugs to: jack@suse.cz\n';

const QUOTA_USAGE = 'quota: Usage: quota [-guPqvswim] [-l | [-Q | -A]] [-F quotaformat]\n' +
    '\tquota [-qvswim] [-l | [-Q | -A]] [-F quotaformat] -u username ...\n' +
    '\tquota [-qvswim] [-l | [-Q | -A]] [-F quotaformat] -g groupname ...\n' +
    '\tquota [-qvswim] [-l | [-Q | -A]] [-F quotaformat] -P projectname ...\n' +
    '\tquota [-qvswugPQm] [-F quotaformat] -f filesystem ...\n\n' +
    '-u, --user                    display quota for user\n' +
    '-g, --group                   display quota for group\n' +
    '-q, --quiet                   print more terse message\n' +
    '-v, --verbose                 print more verbose message\n' +
    '-s, --human-readable          display numbers in human friendly units\n\n' + BUGS;

const SETQUOTA_USAGE = 'setquota: Usage:\n' +
    '  setquota [-u|-g|-P] [-rm] [-F quotaformat] <user|group|project>\n' +
    '\t<block-softlimit> <block-hardlimit> <inode-softlimit> <inode-hardlimit> -a|<filesystem>...\n' +
    '  setquota [-u|-g|-P] [-rm] [-F quotaformat] <-p protouser|protogroup|protoproject> ' +
    '<user|group|project> -a|<filesystem>...\n' +
    '  setquota [-u|-g|-P] [-rm] [-F quotaformat] -b [-c] -a|<filesystem>...\n' +
    '  setquota [-u|-g|-P] [-F quotaformat] -t <blockgrace> <inodegrace> -a|<filesystem>...\n' +
    '  setquota [-u|-g|-P] [-F quotaformat] <user|group|project> -T <blockgrace> <inodegrace> -a|<filesystem>...\n\n' +
    '-u, --user                 set limits for user\n' +
    '-g, --group                set limits for group\n' +
    '-P, --project              set limits for project\n' +
    '-a, --all                  set limits for all filesystems\n' +
    '    --always-resolve       always try to resolve name, even if is\n' +
    '                           composed only of digits\n' +
    '-F, --format=formatname    operate on specific quota format\n' +
    '-p, --prototype=protoname  copy limits from user/group/project\n' +
    '-b, --batch                read limits from standard input\n' +
    '-c, --continue-batch       continue in input processing in case of an error\n' +
    '-r, --remote               set remote quota (via RPC)\n' +
    '-m, --no-mixed-pathnames      trim leading slashes from NFSv4 mountpoints\n' +
    '-t, --edit-period          edit grace period\n' +
    '-T, --edit-times           edit grace times for user/group/project\n' +
    '-h, --help                 display this help text and exit\n' +
    '-V, --version              display version information and exit\n\n' + BUGS;

const REPQUOTA_USAGE = 'repquota: Utility for reporting quotas.\n' +
    'Usage:\nrepquota [-vugs] (-a | mntpoint)\n\n' +
    '-v, --verbose                 display also users/groups without any usage\n' +
    '-u, --user                    display information about users\n' +
    '-g, --group                   display information about groups\n' +
    '-s, --human-readable          display numbers in human friendly units (MB, GB, ...)\n' +
    '-a, --all                     report information for all mount points with\n' +
    '                              quotas\n' +
    '-h, --help                    display this help message and exit\n\n' + BUGS;

const SPACE_UNITS = {'': 1, K: 1, M: 1024, G: 1048576, T: 1073741824};
const COUNT_UNITS = {'': 1, k: 1e3, m: 1e6, g: 1e9, t: 1e12};

/**
 * A number as strtoll() with base 0 reads it, followed by a unit.
 *
 * @param {string} text
 * @param {Object} units suffix => factor
 * @returns {number|null}
 */
const withUnit = (text, units) => {
    const m = /^\s*([+-]?)(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9][0-9]*)?(.*)$/s.exec(text);
    const digits = m[2] || '';
    const unit = m[2] ? m[3] : text;
    if (!Object.prototype.hasOwnProperty.call(units, unit)) {
        return null;
    }
    let n = 0;
    if (/^0[xX]/.test(digits)) {
        n = parseInt(digits.slice(2), 16);
    } else if (digits) {
        n = parseInt(digits, digits[0] === '0' ? 8 : 10);
    }
    return Math.max(0, (m[1] === '-' ? -n : n) * units[unit]);
};

/**
 * Parse a block limit (KiB, or with K, M, G, T).
 *
 * @param {string} text
 * @returns {number|null} KiB
 */
export const parseSpace = (text) => withUnit(text, SPACE_UNITS);

/**
 * Parse an inode limit (with k, m, g, t).
 *
 * @param {string} text
 * @returns {number|null}
 */
export const parseCount = (text) => withUnit(text, COUNT_UNITS);

/**
 * KiB as quota prints it, with -s in the largest unit that keeps at least three digits.
 *
 * @param {number} kb
 * @param {boolean} human
 * @returns {string}
 */
const spaceText = (kb, human) => {
    if (!human) {
        return String(kb);
    }
    let i = 3;
    while (i > 0 && kb < Math.pow(1024, i) * 100) {
        i--;
    }
    return `${Math.ceil(kb / Math.pow(1024, i))}${'KMGT'[i]}`;
};

/**
 * An inode count as quota prints it.
 *
 * @param {number} n
 * @param {boolean} human
 * @returns {string}
 */
const countText = (n, human) => {
    if (!human) {
        return String(n);
    }
    let i = 4;
    while (i > 0 && n < Math.pow(1000, i) * 100) {
        i--;
    }
    return `${Math.ceil(n / Math.pow(1000, i))}${i ? ' kmgt'[i] : ''}`;
};

/**
 * Rounded length of time: "7days" or "23:59".
 *
 * @param {number} seconds
 * @returns {string}
 */
const timeText = (seconds) => {
    const total = Math.floor((seconds + 30) / 60);
    const hours = Math.floor(total / 60);
    const pad = (n) => String(n).padStart(2, '0');
    return hours >= 48 ? `${Math.floor(hours / 24)}days` : `${pad(hours)}:${pad(total % 60)}`;
};

/**
 * What is left of a grace period that ends at a time ("" without a timer).
 *
 * @param {number} end
 * @param {number} now
 * @returns {string}
 */
const leftText = (end, now) => {
    if (!end) {
        return '';
    }
    return end <= now ? 'none' : timeText(end - now);
};

/**
 * Name and id of every user or group, in the order of /etc/passwd and /etc/group.
 *
 * @param {Object} sh
 * @param {string} kind
 * @returns {Array<[string, number]>}
 */
const accounts = (sh, kind) => (kind === 'user'
    ? Object.entries(sh.users).map(([name, u]) => [name, u.uid])
    : Object.entries(sh.groups));

/**
 * The name of an id, or "#id".
 *
 * @param {Object} sh
 * @param {string} kind
 * @param {number} id
 * @returns {string}
 */
const nameOf = (sh, kind, id) => {
    const found = accounts(sh, kind).find((a) => a[1] === id);
    return found ? found[0] : `#${id}`;
};

/**
 * The id of a user or group given by name or number; prints the error of the tools when there is none.
 *
 * @param {Object} ctx
 * @param {string} kind
 * @param {string} name
 * @returns {number|null}
 */
const resolve = (ctx, kind, name) => {
    if (/^[0-9]+$/.test(name)) {
        return Number(name);
    }
    const found = accounts(ctx.shell, kind).find((a) => a[0] === name);
    if (!found) {
        ctx.err(`${ctx.name}: ${kind} ${name} does not exist.\n`);
        return null;
    }
    return found[1];
};

/**
 * May the current user see the quota of this id?
 *
 * @param {Object} sh
 * @param {string} kind
 * @param {number} id
 * @returns {boolean}
 */
const mayRead = (sh, kind, id) => {
    const vfs = sh.vfs;
    if (vfs.uid === 0) {
        return true;
    }
    return kind === 'user' ? vfs.uid === id : vfs.gid === id || (vfs.groups || []).includes(id);
};

/**
 * The message of a refused read.
 *
 * @param {Object} ctx
 * @param {string} kind
 * @param {number} id
 */
const refuse = (ctx, kind, id) => {
    ctx.err(`${ctx.name}: ${nameOf(ctx.shell, kind, id)} (${kind[0]}id ${id}): Permission denied\n`);
};

/**
 * The quota of one user or group.
 *
 * @param {Object} ctx
 * @param {string} kind
 * @param {number} id
 * @param {Object} opts
 * @returns {number} 1 when over a limit or refused
 */
const showQuota = (ctx, kind, id, opts) => {
    const sh = ctx.shell;
    if (!mayRead(sh, kind, id)) {
        refuse(ctx, kind, id);
        return 1;
    }
    const quotas = sh.vfs.quotas;
    quotas.refresh();
    const rec = quotas.get(kind, id);
    const use = quotas.usageOf(kind, id);
    const now = sh.vfs.quotas.now();
    const title = `Disk quotas for ${kind} ${nameOf(sh, kind, id)} (${kind[0]}id ${id}): `;
    const columns = () => 'Filesystem'.padStart(15) + (opts.s ? 'space' : 'blocks').padStart(8) + ' ' +
        'quota'.padStart(7) + 'limit'.padStart(8) + 'grace'.padStart(8) + 'files'.padStart(8) + ' ' + 'quota'.padStart(7) +
        'limit'.padStart(8) + 'grace'.padStart(8);
    const limited = rec.bsoft || rec.bhard || rec.isoft || rec.ihard;
    const state = (used, soft, hard, time) => {
        if (hard && used >= hard) {
            return 'limit';
        }
        if (soft && used > soft) {
            return time > now ? 'grace' : 'over';
        }
        return '';
    };
    const inodes = state(use.inodes, rec.isoft, rec.ihard, rec.itime);
    const blocks = state(use.kb, rec.bsoft, rec.bhard, rec.btime);
    const status = inodes || blocks ? 1 : 0;
    if (opts.q) {
        const messages = {
            file: {limit: 'File limit reached on', grace: 'In file grace period on', over: 'Over file quota on'},
            block: {limit: 'Block limit reached on', grace: 'In block grace period on', over: 'Over block quota on'},
        };
        const lines = [[messages.file, inodes], [messages.block, blocks]].filter((l) => l[1])
            .map(([text, key]) => `\t${text[key]} ${QUOTA_DEVICE}\n`);
        if (lines.length) {
            ctx.out(`${title}\n${lines.join('')}`);
        }
        return status;
    }
    if (!(opts.v || (limited && (use.kb || use.inodes)))) {
        ctx.out(`${title}${limited ? 'no limited resources used' : 'none'}\n`);
        return status;
    }
    const cells = (used, flag, soft, hard, time, text) => ` ${text(used, opts.s).padStart(7)}${flag ? '*' : ' '} ` +
        `${text(soft, opts.s).padStart(6)} ${text(hard, opts.s).padStart(7)} ` +
        (flag ? leftText(time, now) : '').padStart(7);
    ctx.out(`${title}\n${columns()}\n${QUOTA_DEVICE.padStart(15)}` +
        cells(use.kb, blocks, rec.bsoft, rec.bhard, rec.btime, spaceText) +
        cells(use.inodes, inodes, rec.isoft, rec.ihard, rec.itime, countText) + '\n');
    return status;
};

const quota = (ctx) => {
    const sh = ctx.shell;
    const parsed = getopt(ctx.args, {flags: 'ugvsqwh', 'long': {'--user': 'u', '--group': 'g', '--verbose': 'v',
        '--human-readable': 's', '--quiet': 'q', '--no-wrap': 'w', '--help': 'h'}});
    const o = parsed.opts;
    if (parsed.bad || o.h || (o.u && o.g && parsed.operands.length)) {
        ctx.err((parsed.bad ? `quota: invalid option -- '${parsed.bad.replace(/^-+/, '')}'\n` : '') + QUOTA_USAGE);
        return 1;
    }
    const kinds = QUOTA_KINDS.filter((kind) => (kind === 'user' ? o.u || !o.g : o.g));
    const targets = [];
    if (!parsed.operands.length) {
        for (const kind of kinds) {
            const own = kind === 'user' ? [sh.vfs.uid] : [...new Set([sh.vfs.gid, ...(sh.vfs.groups || [])])];
            targets.push(...own.map((id) => [kind, id]));
        }
    }
    const results = targets.map(([kind, id]) => showQuota(ctx, kind, id, o));
    for (const name of parsed.operands) {
        const id = resolve(ctx, kinds[0], name);
        if (id === null) {
            return 1;
        }
        results.push(showQuota(ctx, kinds[0], id, o));
    }
    return Math.max(0, ...results);
};

/**
 * Check the file system operands of setquota and repquota: / or its device.
 *
 * @param {Object} ctx
 * @param {string[]} names
 * @returns {boolean}
 */
const checkMounts = (ctx, names) => {
    let good = 0;
    for (const name of names) {
        if (name === QUOTA_DEVICE || ctx.vfs.exists(name, ctx.shell.cwd) && ctx.vfs.get(name, ctx.shell.cwd) === ctx.vfs.root) {
            good++;
        } else if (ctx.vfs.exists(name, ctx.shell.cwd)) {
            ctx.err(`${ctx.name}: Mountpoint (or device) ${name} not found or has no quota enabled.\n`);
        } else {
            ctx.err(`${ctx.name}: Cannot stat() given mountpoint ${name}: No such file or directory\nSkipping...\n`);
        }
    }
    if (!good) {
        ctx.err(`${ctx.name}: No correct mountpoint specified.\n` +
            `${ctx.name}: Cannot initialize mountpoint scan.\n`);
    }
    return good > 0;
};

const setquota = (ctx) => {
    const sh = ctx.shell;
    const usage = (message) => {
        ctx.err((message ? `setquota: ${message}\n` : '') + SETQUOTA_USAGE);
        return 1;
    };
    const parsed = getopt(ctx.args, {flags: 'ugathTb', withValue: 'p', 'long': {'--user': 'u', '--group': 'g', '--all': 'a',
        '--edit-period': 't', '--help': 'h', '--prototype': 'p', '--edit-times': 'T', '--batch': 'b'}});
    const o = parsed.opts;
    const args = parsed.operands.slice();
    if (parsed.bad || o.h) {
        return usage(parsed.bad ? `invalid option -- '${parsed.bad.replace(/^-+/, '')}'` : '');
    }
    if (o.T || o.b) {
        ctx.err(`setquota: -${o.T ? 'T' : 'b'} is not supported by ShellLab\n`);
        return 1;
    }
    if (o.u && o.g) {
        return usage('Group/user/project quotas cannot be used together.');
    }
    const kind = o.g ? 'group' : 'user';
    let needed = o.t ? 2 : 5;
    if (o.p) {
        needed = 1;
    }
    if (args.length < needed) {
        return usage('Bad number of arguments.');
    }
    let id = null;
    let protoId = null;
    const values = [];
    if (o.t) {
        for (const label of ['Bad block grace time', 'Bad inode grace time']) {
            const text = args.shift();
            if (!/^[0-9]+$/.test(text)) {
                return usage(`${label}: ${text}`);
            }
            values.push(Number(text));
        }
    } else {
        id = resolve(ctx, kind, args.shift());
        if (id === null) {
            return 1;
        }
        if (o.p) {
            protoId = resolve(ctx, kind, parsed.values.p[0]);
            if (protoId === null) {
                return 1;
            }
        } else {
            const fields = [['Bad block softlimit', parseSpace, 'space binary unit. Valid units are K, M, G, T.'],
                ['Bad block hardlimit', parseSpace, 'space binary unit. Valid units are K, M, G, T.'],
                ['Bad inode softlimit', parseCount, 'decimal unit. Valid units are k, m, g, t.'],
                ['Bad inode hardlimit', parseCount, 'decimal unit. Valid units are k, m, g, t.']];
            for (const [label, parse, unit] of fields) {
                const text = args.shift();
                const n = parse(text);
                if (n === null) {
                    return usage(`${label}: ${text}: Unknown ${unit}`);
                }
                values.push(n);
            }
        }
    }
    if (!o.a) {
        if (!args.length) {
            return usage('Mountpoint not specified.');
        }
        if (!checkMounts(ctx, args)) {
            return 2;
        }
    }
    const quotas = sh.vfs.quotas;
    if (sh.vfs.uid !== 0) {
        if (o.t) {
            ctx.err(`setquota: Cannot set info for ${kind} quota file from kernel on ${QUOTA_DEVICE}: ` +
                `Operation not permitted\nsetquota: Error while releasing file on ${QUOTA_DEVICE}\n`);
        } else {
            refuse(ctx, kind, id);
            ctx.err('setquota: Error getting quota information to update.\n');
        }
        return 1;
    }
    if (o.t) {
        quotas.grace[kind] = {block: values[0], inode: values[1]};
        return 0;
    }
    const from = o.p ? quotas.get(kind, protoId) : {bsoft: values[0], bhard: values[1], isoft: values[2], ihard: values[3]};
    quotas.set(kind, id, {bsoft: from.bsoft, bhard: from.bhard, isoft: from.isoft, ihard: from.ihard});
    return 0;
};

/**
 * The report of repquota for users or groups.
 *
 * @param {Object} ctx
 * @param {string} kind
 * @param {Object} opts
 */
const report = (ctx, kind, opts) => {
    const sh = ctx.shell;
    const quotas = sh.vfs.quotas;
    const grace = quotas.grace[kind];
    const title = kind === 'user' ? 'User' : 'Group';
    ctx.out(`*** Report for ${kind} quotas on device ${QUOTA_DEVICE}\n` +
        `Block grace time: ${timeText(grace.block)}; Inode grace time: ${timeText(grace.inode)}\n` +
        `                        ${opts.s ? 'Space' : 'Block'} limits                File limits\n` +
        `${title.padEnd(9)}       used    soft    hard  grace    used  soft  hard  grace\n` +
        '----------------------------------------------------------------------\n');
    if (sh.vfs.uid !== 0) {
        return;
    }
    quotas.refresh();
    const usage = quotas.usage(kind);
    const ids = new Set(accounts(sh, kind).map((a) => a[1]));
    usage.forEach((u, id) => ids.add(id));
    quotas.records[kind].forEach((r, id) => ids.add(id));
    const now = sh.vfs.quotas.now();
    for (const id of ids) {
        const use = usage.get(id) || {kb: 0, inodes: 0};
        if (!use.kb && !use.inodes && !(opts.v && quotas.records[kind].has(id))) {
            continue;
        }
        const rec = quotas.get(kind, id);
        const over = (used, soft, hard) => ((soft && used > soft) || (hard && used > hard) ? '+' : '-');
        const time = (used, soft, end) => (soft && used >= soft ? leftText(end, now) : '');
        const s = (n) => spaceText(n, opts.s).padStart(7);
        const c = (n) => countText(n, opts.s).padStart(5);
        ctx.out(`${nameOf(sh, kind, id).padEnd(9)} ${over(use.kb, rec.bsoft, rec.bhard)}` +
            `${over(use.inodes, rec.isoft, rec.ihard)} ${s(use.kb)} ${s(rec.bsoft)} ${s(rec.bhard)} ` +
            `${time(use.kb, rec.bsoft, rec.btime).padStart(6)} ${countText(use.inodes, opts.s).padStart(7)} ` +
            `${c(rec.isoft)} ${c(rec.ihard)} ${time(use.inodes, rec.isoft, rec.itime).padStart(6)}\n`);
    }
    ctx.out('\n\n');
};

const repquota = (ctx) => {
    const parsed = getopt(ctx.args, {flags: 'ugvsah', 'long': {'--user': 'u', '--group': 'g', '--verbose': 'v',
        '--human-readable': 's', '--all': 'a', '--help': 'h'}});
    const o = parsed.opts;
    if (parsed.bad || o.h) {
        ctx.err((parsed.bad ? `repquota: invalid option -- '${parsed.bad.replace(/^-+/, '')}'\n` : '') + REPQUOTA_USAGE);
        return 1;
    }
    if (Boolean(o.a) === parsed.operands.length > 0) {
        ctx.err('Bad number of arguments.\n' + REPQUOTA_USAGE);
        return 1;
    }
    if (!o.a && !checkMounts(ctx, parsed.operands)) {
        return 1;
    }
    QUOTA_KINDS.filter((kind) => (kind === 'user' ? o.u || !o.g : o.g)).forEach((kind) => report(ctx, kind, o));
    return 0;
};

export const quotaCommands = {quota, setquota, repquota};
