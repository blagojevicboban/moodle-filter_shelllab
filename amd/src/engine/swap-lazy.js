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
 * Swap space: mkswap, swapon and swapoff, after util-linux 2.39. The machine starts with the swap file /swapfile; new
 * swap areas can be made only on partitions.
 *
 * @module     filter_shelllab/engine/swap-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {SECTOR, humanSize, iec, table} from './partitions-lazy';

export const SWAPFILE = '/swapfile';
/** KiB of the swap file of the system; the first page of a swap area holds its header. */
export const SWAPFILE_KIB = 2097148;
const PAGE_KIB = 4;

const mkswap = (ctx) => {
    const disks = ctx.shell.disks;
    let label = '';
    const names = [];
    for (let i = 0; i < ctx.args.length; i++) {
        const a = ctx.args[i];
        if (a === '-L' || a === '--label') {
            label = String(ctx.args[++i] || '').slice(0, 15);
        } else if (a === '-f' || a === '--force') {
            continue;
        } else if (a.startsWith('-')) {
            ctx.err(`mkswap: invalid option -- '${a.replace(/^-+/, '')}'\nTry 'mkswap --help' for more information.\n`);
            return 1;
        } else {
            names.push(a);
        }
    }
    const fail = (text) => {
        ctx.err(`mkswap: ${text}\n`);
        return 1;
    };
    if (names.length !== 1) {
        return fail('error: only one device argument is currently supported');
    }
    const name = names[0];
    const d = disks.find(name);
    if (!d) {
        return fail(ctx.shell.vfs.exists(name, ctx.shell.cwd) ? `${name}: ShellLab makes swap areas only on partitions.`
            : `cannot open ${name}: No such file or directory`);
    }
    if (ctx.shell.vfs.uid !== 0) {
        return fail(`cannot open ${name}: Permission denied`);
    }
    if (!d.part || disks.isExtended(d)) {
        return fail(`error: ${name} is not a partition that can hold a swap area`);
    }
    if (disks.mountpoint(d)) {
        return fail(`error: ${name} is mounted; will not make swapspace`);
    }
    const old = disks.fsOf(d);
    if (old) {
        ctx.err(`mkswap: ${name}: warning: wiping old ${old.type} signature.\n`);
    }
    const fs = disks.format(d, 'swap', label);
    const bytes = fs.sectors * SECTOR - PAGE_KIB * 1024;
    ctx.out(`Setting up swapspace version 1, size = ${iec(fs.sectors)} (${bytes} bytes)\n` +
        `${label ? `LABEL=${label}, ` : 'no label, '}UUID=${fs.uuid}\n`);
    return 0;
};

/**
 * The table of the active swap areas.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const show = (ctx) => {
    const rows = ctx.shell.disks.swaps.map((s) => [s.name, s.name === SWAPFILE ? 'file' : 'partition',
        humanSize(s.kib * 1024), '0B', String(s.prio)]);
    if (rows.length) {
        ctx.out(table(['NAME', 'TYPE', 'SIZE', 'USED', 'PRIO'], rows, [], [false, false, true, true, true]));
    }
    return 0;
};

/**
 * The older table of swapon -s, which is also the content of /proc/swaps.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const summary = (ctx) => {
    const rows = ctx.shell.disks.swaps.map((s) => `${s.name.padEnd(40)}${s.name === SWAPFILE ? 'file\t\t' : 'partition\t'}` +
        `${s.kib}\t\t0\t\t${s.prio}\n`);
    if (rows.length) {
        ctx.out(`Filename\t\t\t\tType\t\tSize\t\tUsed\t\tPriority\n${rows.join('')}`);
    }
    return 0;
};

/**
 * Turn swapping on for one source.
 *
 * @param {Object} ctx
 * @param {string} source a path, UUID=… or LABEL=…
 * @param {boolean} verbose
 * @param {boolean} quiet an area that is already active is no error (swapon -a)
 * @returns {number} exit status
 */
const enable = (ctx, source, verbose, quiet) => {
    const disks = ctx.shell.disks;
    const area = disks.swapArea(source);
    if (!area) {
        ctx.err(`swapon: cannot open ${source}: No such file or directory\n`);
        return 255;
    }
    if (ctx.shell.vfs.uid !== 0) {
        ctx.err(`swapon: cannot open ${area.name}: Permission denied\n`);
        return 255;
    }
    if (disks.swaps.some((s) => s.name === area.name)) {
        if (quiet) {
            if (verbose) {
                ctx.out(`swapon: ${area.name}: already active -- ignored\n`);
            }
            return 0;
        }
        ctx.err(`swapon: ${area.name}: swapon failed: Device or resource busy\n`);
        return 255;
    }
    if (!area.fs) {
        ctx.err(`swapon: ${area.name}: read swap header failed\n`);
        return 255;
    }
    disks.swaps.push({name: area.name, fs: area.fs, kib: area.kib, prio: disks.nextPriority()});
    if (verbose) {
        const bytes = (area.kib + PAGE_KIB) * 1024;
        ctx.out(`swapon: ${area.name}: found signature [pagesize=4096, signature=swap]\n` +
            `swapon: ${area.name}: pagesize=4096, swapsize=${bytes}, devsize=${bytes}\nswapon ${area.name}\n`);
    }
    return 0;
};

const swapon = (ctx) => {
    const flags = new Set();
    const names = [];
    const long = {'--all': 'a', '--verbose': 'v', '--show': 'S', '--summary': 's'};
    for (const a of ctx.args) {
        if (long[a]) {
            flags.add(long[a]);
        } else if (/^-[avs]+$/.test(a)) {
            a.slice(1).split('').forEach((f) => flags.add(f));
        } else if (a.startsWith('-')) {
            ctx.err(`swapon: invalid option -- '${a.replace(/^-+/, '')}'\nTry 'swapon --help' for more information.\n`);
            return 1;
        } else {
            names.push(a);
        }
    }
    if (flags.has('s')) {
        return summary(ctx);
    }
    const all = flags.has('a');
    if (flags.has('S') || (!all && !names.length)) {
        return show(ctx);
    }
    const sources = all ? ctx.shell.disks.fstab().filter((e) => e.type === 'swap' && !e.options.includes('noauto'))
        .map((e) => e.source) : names;
    return sources.reduce((code, source) => enable(ctx, source, flags.has('v'), all) || code, 0);
};

const swapoff = (ctx) => {
    const disks = ctx.shell.disks;
    const all = ctx.args.includes('-a') || ctx.args.includes('--all');
    const verbose = ctx.args.includes('-v') || ctx.args.includes('--verbose');
    const names = ctx.args.filter((a) => !a.startsWith('-'));
    if (!all && !names.length) {
        ctx.err('swapoff: bad usage\nTry \'swapoff --help\' for more information.\n');
        return 16;
    }
    if (ctx.shell.vfs.uid !== 0) {
        ctx.err('swapoff: Not superuser.\n');
        return 16;
    }
    let code = 0;
    for (const source of all ? disks.swaps.map((s) => s.name) : names) {
        const area = disks.swapArea(source);
        const index = area ? disks.swaps.findIndex((s) => s.name === area.name) : -1;
        if (index < 0) {
            ctx.err(`swapoff: ${source}: swapoff failed: ${area ? 'Invalid argument' : 'No such file or directory'}\n`);
            code = 4;
            continue;
        }
        disks.swaps.splice(index, 1);
        if (verbose) {
            ctx.out(`swapoff ${area.name}\n`);
        }
    }
    return code;
};

export const swapCommands = {mkswap, swapon, swapoff};
