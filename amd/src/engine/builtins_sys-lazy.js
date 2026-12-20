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
 * System commands: users and groups, the environment, date, uname, ps, kill, clear, which, basename, dirname.
 *
 * @module     filter_shelllab/engine/builtins_sys-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-nested-ternary */

import {compareBytes} from './vfs-lazy';
import {getopt, badOption} from './common-lazy';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
    'November', 'December'];

/**
 * Format a time like date +FORMAT (UTC).
 *
 * @param {number} seconds Unix time
 * @param {string} format
 * @returns {string}
 */
export const strftime = (seconds, format) => {
    const d = new Date(seconds * 1000);
    const pad = (n, w = 2, c = '0') => String(n).padStart(w, c);
    const map = {
        Y: () => String(d.getUTCFullYear()),
        y: () => pad(d.getUTCFullYear() % 100),
        m: () => pad(d.getUTCMonth() + 1),
        d: () => pad(d.getUTCDate()),
        e: () => pad(d.getUTCDate(), 2, ' '),
        H: () => pad(d.getUTCHours()),
        I: () => pad(((d.getUTCHours() + 11) % 12) + 1),
        M: () => pad(d.getUTCMinutes()),
        S: () => pad(d.getUTCSeconds()),
        p: () => (d.getUTCHours() < 12 ? 'AM' : 'PM'),
        a: () => DAYS[d.getUTCDay()],
        A: () => FULL_DAYS[d.getUTCDay()],
        b: () => MONTHS[d.getUTCMonth()],
        h: () => MONTHS[d.getUTCMonth()],
        B: () => FULL_MONTHS[d.getUTCMonth()],
        j: () => pad(Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1, 3),
        u: () => String(d.getUTCDay() || 7),
        w: () => String(d.getUTCDay()),
        s: () => String(seconds),
        Z: () => 'UTC',
        z: () => '+0000',
        n: () => '\n',
        t: () => '\t',
        '%': () => '%',
    };
    map.F = () => `${map.Y()}-${map.m()}-${map.d()}`;
    map.T = () => `${map.H()}:${map.M()}:${map.S()}`;
    map.D = () => `${map.m()}/${map.d()}/${map.y()}`;
    map.R = () => `${map.H()}:${map.M()}`;
    map.c = () => `${map.a()} ${map.b()} ${map.e()} ${map.T()} ${map.Y()}`;
    return format.replace(/%([A-Za-z%])/g, (m, k) => (map[k] ? map[k]() : m));
};

/**
 * Group names of a user (primary first).
 *
 * @param {Object} sh
 * @param {string} name
 * @returns {string[]}
 */
const groupsOf = (sh, name) => {
    const u = sh.users[name];
    return [sh.groupName(u.gid), ...(u.groups || []).filter((g) => g !== sh.groupName(u.gid))];
};

/**
 * The current user name (root under sudo).
 *
 * @param {Object} sh
 * @returns {string}
 */
const currentUser = (sh) => sh.userName(sh.vfs.uid);

export const KERNEL = '6.8.0-shelllab';
/** The machine starts, and the student logs in, at this time (2026-01-01 00:00 UTC). */
export const BOOT_TIME = 1767225600;

/**
 * The line of uptime, also the first line of w.
 *
 * @param {number} clock
 * @returns {string}
 */
export const uptimeLine = (clock) => ` ${strftime(clock, '%T')} up ${Math.floor((clock - BOOT_TIME) / 60)} min,  ` +
    '1 user,  load average: 0.00, 0.00, 0.00\n';

export const sysCommands = {
    whoami: (ctx) => {
        ctx.out(`${currentUser(ctx.shell)}\n`);
        return 0;
    },
    id: (ctx) => {
        const sh = ctx.shell;
        const o = getopt(ctx.args, {flags: 'ugnG'});
        if (o.bad) {
            ctx.err(badOption('id', o.bad));
            return 1;
        }
        const name = o.operands[0] ?? currentUser(sh);
        const u = sh.users[name];
        if (!u) {
            ctx.err(`id: '${name}': no such user\n`);
            return 1;
        }
        const groups = groupsOf(sh, name);
        if (o.opts.u) {
            ctx.out(`${o.opts.n ? name : u.uid}\n`);
        } else if (o.opts.g) {
            ctx.out(`${o.opts.n ? groups[0] : u.gid}\n`);
        } else if (o.opts.G) {
            ctx.out(`${groups.map((g) => (o.opts.n ? g : sh.groups[g])).join(' ')}\n`);
        } else {
            const list = groups.map((g) => `${sh.groups[g]}(${g})`).join(',');
            ctx.out(`uid=${u.uid}(${name}) gid=${u.gid}(${groups[0]}) groups=${list}\n`);
        }
        return 0;
    },
    groups: (ctx) => {
        const sh = ctx.shell;
        if (!ctx.args.length) {
            ctx.out(`${groupsOf(sh, currentUser(sh)).join(' ')}\n`);
            return 0;
        }
        let code = 0;
        for (const name of ctx.args) {
            if (!sh.users[name]) {
                ctx.err(`groups: '${name}': no such user\n`);
                code = 1;
                continue;
            }
            ctx.out(`${name} : ${groupsOf(sh, name).join(' ')}\n`);
        }
        return code;
    },
    env: (ctx) => {
        const sh = ctx.shell;
        let args = ctx.args.slice();
        const extra = {};
        while (args.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(args[0])) {
            const k = args[0].indexOf('=');
            extra[args[0].slice(0, k)] = args[0].slice(k + 1);
            args = args.slice(1);
        }
        if (args.length) {
            const saved = Object.assign({}, sh.env);
            Object.assign(sh.env, extra);
            try {
                return sh.execArgv(args, ctx.fds, ctx.reader);
            } finally {
                sh.env = saved;
            }
        }
        const all = Object.assign({}, ...[...sh.exported].filter((k) => ctx.env[k] !== undefined).map((k) => ({[k]: ctx.env[k]})),
            extra);
        for (const k of Object.keys(all)) {
            ctx.out(`${k}=${all[k]}\n`);
        }
        return 0;
    },
    printenv: (ctx) => {
        const sh = ctx.shell;
        if (!ctx.args.length) {
            for (const k of [...sh.exported].filter((n) => ctx.env[n] !== undefined)) {
                ctx.out(`${k}=${ctx.env[k]}\n`);
            }
            return 0;
        }
        let code = 0;
        for (const k of ctx.args) {
            if (sh.exported.has(k) && ctx.env[k] !== undefined) {
                ctx.out(`${ctx.env[k]}\n`);
            } else {
                code = 1;
            }
        }
        return code;
    },
    uname: (ctx) => {
        const o = getopt(ctx.args, {flags: 'asnrvmpio'});
        if (o.bad) {
            ctx.err(badOption('uname', o.bad));
            return 1;
        }
        const f = o.opts;
        const parts = [];
        if (f.a || f.s || !Object.keys(f).length) {
            parts.push('Linux');
        }
        if (f.a || f.n) {
            parts.push(ctx.shell.hostname);
        }
        if (f.a || f.r) {
            parts.push(KERNEL);
        }
        if (f.a || f.v) {
            parts.push('#1 SMP ShellLab');
        }
        if (f.a || f.m) {
            parts.push('x86_64');
        }
        if (f.a || f.o) {
            parts.push('GNU/Linux');
        }
        ctx.out(`${parts.join(' ')}\n`);
        return 0;
    },
    hostname: (ctx) => {
        ctx.out(`${ctx.shell.hostname}\n`);
        return 0;
    },
    date: (ctx) => {
        let seconds = ctx.shell.clock;
        let format = '%a %b %e %H:%M:%S %Z %Y';
        for (let i = 0; i < ctx.args.length; i++) {
            const a = ctx.args[i];
            if (a.startsWith('+')) {
                format = a.slice(1);
            } else if (a === '-u' || a === '--utc') {
                continue;
            } else if (a === '-d' || a.startsWith('--date=')) {
                const v = a === '-d' ? ctx.args[++i] : a.slice(7);
                const m = /^@(-?[0-9]+)$/.exec(v ?? '');
                if (!m) {
                    ctx.err(`date: invalid date '${v}'\n`);
                    return 1;
                }
                seconds = Number(m[1]);
            } else if (a === '-I' || a === '--iso-8601') {
                format = '%Y-%m-%d';
            } else if (a === '-R') {
                format = '%a, %d %b %Y %H:%M:%S %z';
            } else {
                ctx.err(`date: invalid date '${a}'\n`);
                return 1;
            }
        }
        ctx.out(`${strftime(seconds, format)}\n`);
        return 0;
    },
    sleep: (ctx) => {
        if (!ctx.args.length) {
            ctx.err("sleep: missing operand\nTry 'sleep --help' for more information.\n");
            return 1;
        }
        let seconds = 0;
        for (const a of ctx.args) {
            if (!/^[0-9]*\.?[0-9]+[smhd]?$/.test(a)) {
                ctx.err(`sleep: invalid time interval '${a}'\nTry 'sleep --help' for more information.\n`);
                return 1;
            }
            seconds += parseFloat(a) * ({m: 60, h: 3600, d: 86400}[a.slice(-1)] || 1);
        }
        // Nothing waits and the clock of the command lines stays: only the grace periods of quotas run on.
        ctx.vfs.quotas.slept += Math.floor(seconds);
        return 0;
    },
    clear: (ctx) => {
        if (!ctx.env.TERM) {
            ctx.err('TERM environment variable not set.\n');
            return 1;
        }
        ctx.shell.clearScreen = true;
        return 0;
    },
    basename: (ctx) => {
        let args = ctx.args.slice();
        let multiple = false;
        let suffix = null;
        while (args.length && args[0].startsWith('-') && args[0] !== '-') {
            if (args[0] === '-a') {
                multiple = true;
                args = args.slice(1);
            } else if (args[0] === '-s') {
                suffix = args[1];
                multiple = true;
                args = args.slice(2);
            } else if (args[0] === '--') {
                args = args.slice(1);
                break;
            } else {
                ctx.err(badOption('basename', args[0].slice(1, 2)));
                return 1;
            }
        }
        if (!args.length) {
            ctx.err("basename: missing operand\nTry 'basename --help' for more information.\n");
            return 1;
        }
        if (!multiple) {
            if (args.length > 2) {
                ctx.err(`basename: extra operand '${args[2]}'\nTry 'basename --help' for more information.\n`);
                return 1;
            }
            suffix = args[1] ?? null;
            args = [args[0]];
        }
        for (const a of args) {
            let b = a.replace(/\/+$/, '');
            b = b === '' ? (a.startsWith('/') ? '/' : '') : b.slice(b.lastIndexOf('/') + 1);
            if (suffix && b !== suffix && b.endsWith(suffix)) {
                b = b.slice(0, -suffix.length);
            }
            ctx.out(`${b}\n`);
        }
        return 0;
    },
    dirname: (ctx) => {
        if (!ctx.args.length) {
            ctx.err("dirname: missing operand\nTry 'dirname --help' for more information.\n");
            return 1;
        }
        for (const a of ctx.args) {
            let d = a.replace(/\/+$/, '');
            if (d === '') {
                ctx.out(a.startsWith('/') ? '/\n' : '.\n');
                continue;
            }
            const k = d.lastIndexOf('/');
            if (k < 0) {
                ctx.out('.\n');
                continue;
            }
            d = d.slice(0, k).replace(/\/+$/, '');
            ctx.out(`${d === '' ? '/' : d}\n`);
        }
        return 0;
    },
    which: (ctx) => {
        let code = 0;
        for (const name of ctx.args.filter((a) => !a.startsWith('-'))) {
            const k = ctx.shell.lookup(name);
            if (k && k.kind === 'file') {
                ctx.out(`${k.path}\n`);
            } else if (k && k.kind === 'builtin' &&
                    ['echo', 'printf', 'test', '[', 'true', 'false', 'kill', 'pwd'].includes(name)) {
                ctx.out(`/usr/bin/${name}\n`);
            } else {
                code = 1;
            }
        }
        return code;
    },
    ps: (ctx) => {
        const sh = ctx.shell;
        const full = ctx.args.some((a) => /^-?[a-zA-Z]*[aefux]/.test(a));
        if (full) {
            ctx.out('USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND\n');
            ctx.out(`${currentUser(sh).padEnd(8)}    4242  0.0  0.0   8624  5376 pts/0    Ss   00:00   0:00 -bash\n`);
            ctx.out(`${currentUser(sh).padEnd(8)}    4243  0.0  0.0  11012  4352 pts/0    R+   00:00   0:00 ps ` +
                `${ctx.args.join(' ')}\n`);
        } else {
            ctx.out('    PID TTY          TIME CMD\n   4242 pts/0    00:00:00 bash\n   4243 pts/0    00:00:00 ps\n');
        }
        return 0;
    },
    kill: (ctx) => {
        const targets = ctx.args.filter((a) => !a.startsWith('-'));
        if (ctx.args[0] === '-l') {
            ctx.out(' 1) SIGHUP\t 2) SIGINT\t 3) SIGQUIT\t 9) SIGKILL\t15) SIGTERM\n');
            return 0;
        }
        if (!targets.length) {
            ctx.err('kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]\n');
            return 2;
        }
        let code = 0;
        for (const t of targets) {
            if (!/^[0-9]+$/.test(t)) {
                ctx.err(`${ctx.shell.prefix()}kill: ${t}: arguments must be process or job IDs\n`);
            } else {
                ctx.err(`${ctx.shell.prefix()}kill: (${t}) - No such process\n`);
            }
            code = 1;
        }
        return code;
    },
    users: (ctx) => {
        ctx.out(`${currentUser(ctx.shell)}\n`);
        return 0;
    },
    uptime: (ctx) => {
        ctx.out(uptimeLine(ctx.shell.clock));
        return 0;
    },
    getent: (ctx) => {
        const sh = ctx.shell;
        if (ctx.args[0] === 'passwd') {
            const names = ctx.args.length > 1 ? ctx.args.slice(1) : Object.keys(sh.users);
            let code = 0;
            for (const n of names) {
                const u = sh.users[n];
                if (!u) {
                    code = 2;
                    continue;
                }
                ctx.out(`${n}:x:${u.uid}:${u.gid}:${n === 'root' ? 'root' : ''}:${u.home}:${u.shell}\n`);
            }
            return code;
        }
        if (ctx.args[0] === 'group') {
            const names = ctx.args.length > 1 ? ctx.args.slice(1) : Object.keys(sh.groups);
            let code = 0;
            for (const g of names) {
                if (sh.groups[g] === undefined) {
                    code = 2;
                    continue;
                }
                const members = Object.keys(sh.users).filter((n) => (sh.users[n].groups || []).includes(g)).sort(compareBytes);
                ctx.out(`${g}:x:${sh.groups[g]}:${members.join(',')}\n`);
            }
            return code;
        }
        ctx.err(`Unknown database: ${ctx.args[0] ?? ''}\n`);
        return 1;
    },
};
