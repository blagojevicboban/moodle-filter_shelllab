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
 * Commands that describe the machine, its logins and its network: free, lscpu, who, w, last, ip and ping. The machine is
 * made up: 4 processors, 4 GiB of memory, the network card enp0s3 at 192.168.1.10/24 with the gateway 192.168.1.1. The
 * only login is the one of the student, on pts/0 since the machine started. No packet leaves the browser: only the
 * machine itself and the gateway answer.
 *
 * @module     filter_shelllab/engine/builtins_machine-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {BOOT_TIME, KERNEL, strftime, uptimeLine} from './builtins_sys-lazy';

const ADDRESS = '192.168.1.10';
const TTY = 'pts/0';
const GATEWAY = '192.168.1.1';

/** Memory in KiB: total, used, free, shared, buff/cache, available. */
const MEMORY = [4026532, 612340, 2894112, 12288, 520080, 3414192];

/**
 * A number of KiB as free -h prints it.
 *
 * @param {number} kib
 * @returns {string}
 */
const human = (kib) => {
    if (kib === 0) {
        return '0B';
    }
    const units = ['Ki', 'Mi', 'Gi'];
    let n = kib;
    let i = 0;
    while (n >= 1024 && i < units.length - 1) {
        n /= 1024;
        i++;
    }
    return `${n < 10 ? n.toFixed(1) : Math.round(n)}${units[i]}`;
};

const free = (ctx) => {
    let format = String;
    for (const a of ctx.args) {
        if (a === '-h' || a === '--human') {
            format = human;
        } else if (a === '-m' || a === '--mebi') {
            format = (n) => String(Math.floor(n / 1024));
        } else if (a === '-g' || a === '--gibi') {
            format = (n) => String(Math.floor(n / 1048576));
        } else if (a !== '-k' && a !== '--kibi') {
            ctx.err(`free: invalid option -- '${a.replace(/^-+/, '')}'\n`);
            return 1;
        }
    }
    const row = (name, values) => `${name.padEnd(8)}${values.map((v) => format(v).padStart(12)).join('')}\n`;
    const swap = ctx.shell.disks.swapTotal();
    ctx.out('               total        used        free      shared  buff/cache   available\n' +
        row('Mem:', MEMORY) + row('Swap:', [swap, 0, swap]));
    return 0;
};

const lscpu = (ctx) => {
    const rows = [['Architecture:', 'x86_64'], ['  CPU op-mode(s):', '32-bit, 64-bit'], ['  Byte Order:', 'Little Endian'],
        ['CPU(s):', '4'], ['  On-line CPU(s) list:', '0-3'], ['Vendor ID:', 'GenuineIntel'],
        ['  Model name:', 'ShellLab virtual processor'], ['    Thread(s) per core:', '2'], ['    Core(s) per socket:', '2'],
        ['    Socket(s):', '1'], ['L1d cache:', '96 KiB (2 instances)'], ['L2 cache:', '2.5 MiB (2 instances)'],
        ['L3 cache:', '6 MiB (1 instance)']];
    ctx.out(rows.map(([name, value]) => `${name.padEnd(25)}${value}\n`).join(''));
    return 0;
};

const who = (ctx) => {
    const flags = new Set();
    // "who am i" names the login of the terminal, which is the only one.
    for (const a of ctx.args.filter((x) => x !== 'am' && x !== 'i')) {
        const bad = /^-[Hbq]+$/.test(a) ? null : a.replace(/^-/, '')[0];
        if (!a.startsWith('-')) {
            ctx.err(`who: extra operand '${a}'\n`);
            return 1;
        }
        if (bad) {
            ctx.err(`who: invalid option -- '${bad}'\nTry 'who --help' for more information.\n`);
            return 1;
        }
        a.slice(1).split('').forEach((f) => flags.add(f));
    }
    const user = ctx.shell.user;
    const time = strftime(BOOT_TIME, '%Y-%m-%d %H:%M');
    if (flags.has('q')) {
        ctx.out(`${user}\n# users=1\n`);
        return 0;
    }
    if (flags.has('H')) {
        ctx.out('NAME     LINE         TIME             COMMENT\n');
    }
    ctx.out(flags.has('b') ? `         system boot  ${time}\n` : `${user.padEnd(8)} ${TTY.padEnd(12)} ${time}\n`);
    return 0;
};

const w = (ctx) => {
    let header = true;
    let wanted = null;
    for (const a of ctx.args) {
        if (a === '-h' || a === '--no-header') {
            header = false;
        } else if (a.startsWith('-')) {
            ctx.err(`w: invalid option -- '${a.replace(/^-+/, '')[0]}'\n`);
            return 1;
        } else {
            wanted = a;
        }
    }
    if (header) {
        ctx.out(`${uptimeLine(ctx.shell.clock)}USER     TTY      FROM             LOGIN@   IDLE   JCPU   PCPU  WHAT\n`);
    }
    const user = ctx.shell.user;
    if (wanted === null || wanted === user) {
        ctx.out(`${user.slice(0, 8).padEnd(9)}${TTY.padEnd(9)}${'-'.padEnd(17)}${strftime(BOOT_TIME, '%H:%M')}    ` +
            '0.00s  0.01s  0.00s w\n');
    }
    return 0;
};

const last = (ctx) => {
    let limit = Infinity;
    const names = [];
    for (let i = 0; i < ctx.args.length; i++) {
        const a = ctx.args[i];
        const m = /^-(?:n)?([0-9]*)$/.exec(a);
        if (m && a !== '-') {
            const value = m[1] || ctx.args[++i];
            if (!/^[0-9]+$/.test(value ?? '')) {
                ctx.err(`last: failed to parse number: '${value ?? ''}'\n`);
                return 1;
            }
            // As last, "-n 0" shows everything.
            limit = Number(value) || Infinity;
        } else if (a.startsWith('-')) {
            ctx.err(`last: invalid option -- '${a.replace(/^-+/, '')[0]}'\nTry 'last --help' for more information.\n`);
            return 1;
        } else {
            names.push(a);
        }
    }
    const since = strftime(BOOT_TIME, '%a %b %e %H:%M');
    const row = (user, line, host, state) =>
        `${user.slice(0, 8).padEnd(9)}${line.padEnd(13)}${host.padEnd(16)} ${since}   ${state}\n`;
    const entries = [
        {keys: [ctx.shell.user, TTY], text: row(ctx.shell.user, TTY, '', 'still logged in')},
        {keys: ['reboot', 'system boot'], text: row('reboot', 'system boot', KERNEL, 'still running')},
    ];
    const shown = entries.filter((e) => !names.length || names.some((n) => e.keys.includes(n))).slice(0, limit);
    ctx.out(`${shown.map((e) => e.text).join('')}\nwtmp begins ${strftime(BOOT_TIME, '%a %b %e %H:%M:%S %Y')}\n`);
    return 0;
};

const LINKS = [
    {name: 'lo', flags: 'LOOPBACK,UP,LOWER_UP', mtu: 65536, qdisc: 'noqueue', state: 'UNKNOWN', type: 'loopback',
        mac: '00:00:00:00:00:00', brd: '00:00:00:00:00:00', inet: ['127.0.0.1/8 scope host lo'], inet6: '::1/128 scope host'},
    {name: 'enp0s3', flags: 'BROADCAST,MULTICAST,UP,LOWER_UP', mtu: 1500, qdisc: 'fq_codel', state: 'UP', type: 'ether',
        mac: '08:00:27:4e:66:a1', brd: 'ff:ff:ff:ff:ff:ff',
        inet: [`${ADDRESS}/24 brd 192.168.1.255 scope global enp0s3`], inet6: 'fe80::a00:27ff:fe4e:66a1/64 scope link'},
];

const ip = (ctx) => {
    const flags = ctx.args.filter((a) => a.startsWith('-'));
    const words = ctx.args.filter((a) => !a.startsWith('-'));
    const brief = flags.includes('-br') || flags.includes('-brief');
    const only4 = flags.includes('-4');
    const [object, action = 'show', ...rest] = words;
    const is = (name) => !!object && name.startsWith(object);
    if (!object) {
        ctx.err('Usage: ip [ OPTIONS ] OBJECT { COMMAND | help }\nwhere  OBJECT := { address | link | route }\n');
        return 255;
    }
    if (!'show'.startsWith(action) && !'list'.startsWith(action)) {
        ctx.err('ip: ShellLab only shows the network configuration (ip address, ip link, ip route)\n');
        return 1;
    }
    if (is('route')) {
        ctx.out(`default via ${GATEWAY} dev enp0s3 proto static \n` +
            `192.168.1.0/24 dev enp0s3 proto kernel scope link src ${ADDRESS} \n`);
        return 0;
    }
    const address = is('address');
    if (!address && !is('link')) {
        ctx.err(`Object "${object}" is unknown, try "ip help".\n`);
        return 1;
    }
    const wanted = rest[0] === 'dev' ? rest[1] : rest[0];
    if (wanted !== undefined && !LINKS.some((l) => l.name === wanted)) {
        ctx.err(`Device "${wanted}" does not exist.\n`);
        return 1;
    }
    LINKS.forEach((l, i) => {
        if (wanted !== undefined && l.name !== wanted) {
            return;
        }
        if (brief) {
            const rest6 = only4 ? '' : `${l.inet6.split(' ')[0]} `;
            ctx.out(address ? `${l.name.padEnd(17)}${l.state.padEnd(15)}${l.inet[0].split(' ')[0]} ${rest6}\n`
                : `${l.name.padEnd(17)}${l.state.padEnd(15)}${l.mac} <${l.flags}> \n`);
            return;
        }
        ctx.out(`${i + 1}: ${l.name}: <${l.flags}> mtu ${l.mtu} qdisc ${l.qdisc} state ${l.state} ` +
            `${address ? '' : 'mode DEFAULT '}group default qlen 1000\n    link/${l.type} ${l.mac} brd ${l.brd}\n`);
        if (address) {
            const lifetimes = '       valid_lft forever preferred_lft forever\n';
            l.inet.forEach((a) => ctx.out(`    inet ${a}\n${lifetimes}`));
            if (!only4) {
                ctx.out(`    inet6 ${l.inet6} \n${lifetimes}`);
            }
        }
    });
    return 0;
};

/**
 * The address of a name or an address, null when the name is unknown.
 *
 * @param {Object} sh
 * @param {string} target
 * @returns {string|null}
 */
const resolve = (sh, target) => {
    if (/^([0-9]{1,3}\.){3}[0-9]{1,3}$/.test(target)) {
        return target.split('.').every((n) => Number(n) < 256) ? target : null;
    }
    if (target === 'localhost' || target === sh.hostname) {
        return target === 'localhost' ? '127.0.0.1' : '127.0.1.1';
    }
    return target === '_gateway' ? GATEWAY : null;
};

const ping = (ctx) => {
    let count = 4;
    const targets = [];
    for (let i = 0; i < ctx.args.length; i++) {
        const m = /^-c([0-9]*)$/.exec(ctx.args[i]);
        if (m) {
            const value = m[1] || ctx.args[++i];
            if (!/^[0-9]+$/.test(value ?? '') || Number(value) < 1) {
                ctx.err(`ping: invalid argument: '${value ?? ''}'\n`);
                return 1;
            }
            count = Math.min(Number(value), 20);
        } else if (ctx.args[i].startsWith('-')) {
            ctx.err(`ping: invalid option -- '${ctx.args[i].slice(1)}'\n`);
            return 2;
        } else {
            targets.push(ctx.args[i]);
        }
    }
    if (!targets.length) {
        ctx.err('ping: usage error: Destination address required\n');
        return 1;
    }
    const target = targets[targets.length - 1];
    const address = resolve(ctx.shell, target);
    if (!address) {
        ctx.err(`ping: ${target}: Name or service not known\n`);
        return 2;
    }
    const local = address.startsWith('127.') || address === ADDRESS;
    if (!local && !address.startsWith('192.168.1.')) {
        ctx.err('ping: connect: Network is unreachable\n');
        return 2;
    }
    const answers = local || address === GATEWAY;
    ctx.out(`PING ${target} (${address}) 56(84) bytes of data.\n`);
    const name = target === address ? address : `${target} (${address})`;
    const times = [];
    for (let i = 1; i <= count; i++) {
        ctx.shell.step();
        const time = (local ? 0.031 : 0.412) + (i % 3) * 0.007;
        times.push(time);
        ctx.out(answers ? `64 bytes from ${name}: icmp_seq=${i} ttl=64 time=${time.toFixed(3)} ms\n`
            : `From ${ADDRESS} icmp_seq=${i} Destination Host Unreachable\n`);
    }
    const total = (count - 1) * 1000 + count;
    ctx.out(`\n--- ${target} ping statistics ---\n`);
    if (!answers) {
        ctx.out(`${count} packets transmitted, 0 received, +${count} errors, 100% packet loss, time ${total}ms\n\n`);
        return 1;
    }
    const avg = times.reduce((a, b) => a + b, 0) / count;
    const mdev = Math.sqrt(times.reduce((a, b) => a + (b - avg) ** 2, 0) / count);
    ctx.out(`${count} packets transmitted, ${count} received, 0% packet loss, time ${total}ms\n` +
        `rtt min/avg/max/mdev = ${[Math.min(...times), avg, Math.max(...times), mdev].map((n) => n.toFixed(3)).join('/')} ms\n`);
    return 0;
};

export const machineCommands = {free, lscpu, who, w, last, ip, ping};
