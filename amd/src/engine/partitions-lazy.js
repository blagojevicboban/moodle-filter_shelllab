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
 * The partition tables of the simulated disks and the fdisk command that edits them: MBR (DOS) tables with primary,
 * extended and logical partitions, and GPT tables. The dialogue follows fdisk of util-linux 2.39. The lists of partition
 * types are shortened.
 *
 * @module     filter_shelllab/engine/partitions-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {gitObjectId, utf8} from './sha1-lazy';
import {interact} from './interact-lazy';

export const SECTOR = 512;
/** First usable sector of a disk (1 MiB alignment), also the room before every logical partition. */
export const FIRST = 2048;
export const UNIT = {K: 1024, M: 1048576, G: 1073741824, T: 1099511627776};

const DOS_TYPES = {'5': 'Extended', '7': 'HPFS/NTFS/exFAT', 'b': 'W95 FAT32', 'c': 'W95 FAT32 (LBA)',
    '82': 'Linux swap / Solaris', '83': 'Linux', '85': 'Linux extended', '8e': 'Linux LVM', 'ef': 'EFI (FAT-12/16/32)',
    'fd': 'Linux raid autodetect'};
const DOS_ALIASES = {linux: '83', swap: '82', extended: '5', uefi: 'ef', raid: 'fd', lvm: '8e', linuxex: '85'};
const GPT_TYPES = {'1': 'EFI System', '11': 'Microsoft basic data', '19': 'Linux swap', '20': 'Linux filesystem',
    '42': 'Linux home', '43': 'Linux RAID', '44': 'Linux LVM'};
const GPT_ALIASES = {linux: '20', swap: '19', home: '42', uefi: '1', raid: '43', lvm: '44'};
/** The highest logical partition number. */
const LAST_LOGICAL = 15;

/**
 * Hex digits derived from a text, so that identifiers are the same when an attempt is replayed.
 *
 * @param {string} seed
 * @returns {string} 40 digits
 */
export const digits = (seed) => gitObjectId('blob', utf8(`shelllab-disk ${seed}`));

/**
 * A GUID of a GPT disk or partition.
 *
 * @param {string} seed
 * @returns {string} in capitals, as fdisk prints it
 */
export const guid = (seed) => {
    const h = digits(seed);
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`.toUpperCase();
};

/**
 * A size like lsblk prints it: powers of 1024, one decimal unless it is zero.
 *
 * @param {number} bytes
 * @returns {string}
 */
export const humanSize = (bytes) => {
    const units = ['B', 'K', 'M', 'G', 'T'];
    let i = 0;
    let n = bytes;
    while (n >= 1024 && i < units.length - 1) {
        n /= 1024;
        i++;
    }
    return `${String(Math.round(n * 10) / 10)}${units[i]}`;
};

/**
 * "500 MiB" as fdisk names the size of a new partition.
 *
 * @param {number} sectors
 * @returns {string}
 */
export const iec = (sectors) => {
    const s = humanSize(sectors * SECTOR);
    return `${s.slice(0, -1)} ${s.slice(-1)}iB`;
};

/**
 * A table with columns as wide as their longest value.
 *
 * @param {string[]} head
 * @param {Array<string[]>} rows
 * @param {number[]} min smallest widths
 * @param {boolean[]} right right aligned columns
 * @returns {string}
 */
export const table = (head, rows, min, right) => {
    const widths = head.map((h, i) => Math.max(h.length, min[i] || 0, ...rows.map((r) => r[i].length)));
    return [head, ...rows].map((r) => r.map((v, i) => {
        if (right[i]) {
            return v.padStart(widths[i]);
        }
        return i === r.length - 1 ? v : v.padEnd(widths[i]);
    }).join(' ') + '\n').join('');
};

/**
 * Is the partition the extended partition of an MBR table?
 *
 * @param {Object} disk
 * @param {Object} part
 * @returns {boolean}
 */
export const isExtended = (disk, part) => disk.label !== 'gpt' && (part.type === '5' || part.type === '85');

/**
 * The name of the type of a partition.
 *
 * @param {Object} disk
 * @param {string} type
 * @returns {string}
 */
const typeName = (disk, type) => (disk.label === 'gpt' ? GPT_TYPES : DOS_TYPES)[type] || 'unknown';

/**
 * The block of fdisk -l for one disk.
 *
 * @param {Object} disk
 * @returns {string}
 */
const printDisk = (disk) => {
    let out = `Disk /dev/${disk.name}: ${iec(disk.sectors)}, ${disk.sectors * SECTOR} bytes, ${disk.sectors} sectors\n` +
        `Units: sectors of 1 * 512 = 512 bytes\nSector size (logical/physical): 512 bytes / 512 bytes\n` +
        'I/O size (minimum/optimal): 512 bytes / 512 bytes\n';
    if (!disk.id) {
        return out;
    }
    const gpt = disk.label === 'gpt';
    out += `Disklabel type: ${gpt ? 'gpt' : 'dos'}\nDisk identifier: ${gpt ? '' : '0x'}${disk.id}\n`;
    if (!disk.parts.length) {
        return out;
    }
    const head = ['Device', ...(gpt ? [] : ['Boot']), 'Start', 'End', 'Sectors', 'Size', ...(gpt ? [] : ['Id']), 'Type'];
    const rows = disk.parts.map((p) => [`/dev/${disk.name}${p.num}`, ...(gpt ? [] : [p.boot ? '*' : '']), String(p.start),
        String(p.start + p.sectors - 1), String(p.sectors), humanSize(p.sectors * SECTOR), ...(gpt ? [] : [p.type]),
        typeName(disk, p.type)]);
    const size = head.indexOf('Size');
    const min = head.map((h, i) => (i === size ? Math.max(...rows.map((r) => r[i].length)) + 1 : 0));
    const right = head.map((h) => ['Start', 'End', 'Sectors', 'Size', 'Id'].includes(h));
    return `${out}\n${table(head, rows, min, right)}`;
};

/**
 * The last sector a partition may use: GPT keeps a copy of its table at the end of the disk.
 *
 * @param {Object} disk
 * @returns {number}
 */
const lastUsable = (disk) => disk.sectors - (disk.label === 'gpt' ? 34 : 1);

/**
 * The free ranges for primary (or GPT) partitions.
 *
 * @param {Object} disk
 * @returns {Array<{start: number, end: number}>}
 */
const primaryGaps = (disk) => {
    const out = [];
    const last = lastUsable(disk);
    let at = FIRST;
    const taken = disk.parts.filter((p) => disk.label === 'gpt' || p.num <= 4).sort((a, b) => a.start - b.start);
    for (const p of taken) {
        if (p.start > at) {
            out.push({start: at, end: p.start - 1});
        }
        at = Math.max(at, p.start + p.sectors);
    }
    if (at <= last) {
        out.push({start: at, end: last});
    }
    return out;
};

/**
 * The free ranges inside the extended partition; every logical partition keeps room for its boot record before it.
 *
 * @param {Object} disk
 * @param {Object} extended
 * @returns {Array<{start: number, end: number}>}
 */
const logicalGaps = (disk, extended) => {
    const out = [];
    let at = extended.start;
    const add = (end) => {
        if (at + FIRST <= end) {
            out.push({start: at + FIRST, end});
        }
    };
    for (const p of disk.parts.filter((x) => x.num > 4).sort((a, b) => a.start - b.start)) {
        add(p.start - FIRST - 1);
        at = p.start + p.sectors;
    }
    add(extended.start + extended.sectors - 1);
    return out;
};

/**
 * "1,2" or "1-3": partition numbers as fdisk offers them.
 *
 * @param {number[]} nums sorted
 * @returns {string}
 */
const ranges = (nums) => {
    const out = [];
    for (let i = 0; i < nums.length; i++) {
        let j = i;
        while (nums[j + 1] === nums[j] + 1) {
            j++;
        }
        if (j - i > 1) {
            out.push(`${nums[i]}-${nums[j]}`);
            i = j;
        } else {
            out.push(String(nums[i]));
        }
    }
    return out.join(',');
};

/**
 * Ask for a number in a range until the answer is valid. Yields prompts, receives lines.
 *
 * @param {Function} out
 * @param {string} prompt
 * @param {number} fallback value of an empty answer
 * @param {Function} parse text => number or null
 * @returns {Generator}
 */
function* askNumber(out, prompt, fallback, parse) {
    for (;;) {
        const answer = (yield prompt).trim();
        const n = answer === '' ? fallback : parse(answer);
        if (n !== null) {
            return n;
        }
        out('Value out of range.\n');
    }
}

/**
 * The number of a new primary or GPT partition: asked only when there is a choice.
 *
 * @param {Function} out
 * @param {number[]} free
 * @returns {Generator}
 */
function* askFree(out, free) {
    if (free.length === 1) {
        out(`Selected partition ${free[0]}\n`);
        return free[0];
    }
    return yield* askNumber(out, `Partition number (${ranges(free)}, default ${free[0]}): `, free[0],
        (a) => (free.includes(Number(a)) ? Number(a) : null));
}

/**
 * Ask for the first and the last sector of a new partition and add it to the table.
 *
 * @param {Function} out
 * @param {Object} disk partition table being edited
 * @param {Array<{start: number, end: number}>} space free ranges, not empty
 * @param {Object} part num and type of the new partition
 * @returns {Generator}
 */
function* addPartition(out, disk, space, part) {
    const min = space[0].start;
    const max = space[space.length - 1].end;
    const start = yield* askNumber(out, `First sector (${min}-${max}, default ${min}): `, min, (a) => {
        const n = /^[0-9]+$/.test(a) ? Number(a) : null;
        return n !== null && space.some((g) => n >= g.start && n <= g.end) ? n : null;
    });
    const end = space.find((g) => start >= g.start && start <= g.end).end;
    // At the end of a GPT disk the default stops at the last whole MiB.
    const aligned = Math.floor((end + 1) / FIRST) * FIRST - 1;
    const fallback = disk.label === 'gpt' && end === lastUsable(disk) && aligned > start ? aligned : end;
    const last = yield* askNumber(out, `Last sector, +/-sectors or +/-size{K,M,G,T,P} (${start}-${end}, default ${fallback}): `,
        fallback, (a) => {
            const m = /^([+-]?)([0-9]+)([KMGTP]?)(?:i?B)?$/i.exec(a);
            if (!m || (m[3] && m[1] !== '+')) {
                return null;
            }
            let n = Number(m[2]);
            if (m[3]) {
                n = start + n * UNIT[m[3].toUpperCase()] / SECTOR - 1;
            } else if (m[1] === '+') {
                n += start;
            } else if (m[1] === '-') {
                n = end - n;
            }
            return Number.isInteger(n) && n >= start && n <= end ? n : null;
        });
    const made = {num: part.num, start, sectors: last - start + 1, type: part.type};
    if (disk.label === 'gpt') {
        made.uuid = guid(`part ${disk.name} ${disk.id} ${part.num} ${start}`);
    }
    disk.parts.push(made);
    disk.parts.sort((a, b) => a.num - b.num);
    out(`\nCreated a new partition ${part.num} of type '${typeName(disk, part.type)}' and of size ${iec(made.sectors)}.\n`);
}

/**
 * A new logical partition inside the extended partition.
 *
 * @param {Function} out
 * @param {Object} disk
 * @param {Object} extended
 * @returns {Generator}
 */
function* newLogical(out, disk, extended) {
    const num = 5 + disk.parts.filter((p) => p.num > 4).length;
    const space = num > LAST_LOGICAL ? [] : logicalGaps(disk, extended);
    out(`Adding logical partition ${num}\n`);
    if (!space.length) {
        out('No free sectors available.\n');
        return;
    }
    yield* addPartition(out, disk, space, {num, type: '83'});
}

/**
 * The command n of fdisk for an MBR table: a primary, extended or logical partition.
 *
 * @param {Function} out
 * @param {Object} disk
 * @returns {Generator}
 */
function* newDos(out, disk) {
    const free = [1, 2, 3, 4].filter((n) => !disk.parts.some((p) => p.num === n));
    const extended = disk.parts.find((p) => isExtended(disk, p));
    const space = primaryGaps(disk);
    if (!free.length || !space.length) {
        if (extended) {
            out('All space for primary partitions is in use.\n');
            yield* newLogical(out, disk, extended);
        } else {
            out(free.length ? 'No free sectors available.\n'
                : 'To create more partitions, first replace a primary with an extended partition.\n');
        }
        return;
    }
    const primary = disk.parts.filter((p) => p.num <= 4 && p !== extended).length;
    const other = extended ? '   l   logical (numbered from 5)\n' : '   e   extended (container for logical partitions)\n';
    out(`Partition type\n   p   primary (${primary} primary, ${extended ? 1 : 0} extended, ${free.length} free)\n${other}`);
    const fallback = !extended && free.length === 1 ? 'e' : 'p';
    let type = (yield `Select (default ${fallback}): `).trim();
    if (type === '') {
        type = fallback;
        out(`\nUsing default response ${type}.\n`);
    }
    if (type === 'l' && extended) {
        yield* newLogical(out, disk, extended);
    } else if (type === 'p' || (type === 'e' && !extended)) {
        const num = yield* askFree(out, free);
        yield* addPartition(out, disk, space, {num, type: type === 'e' ? '5' : '83'});
    } else {
        out(`Invalid partition type \`${type}'\n`);
    }
}

/**
 * The command n of fdisk for a GPT table.
 *
 * @param {Function} out
 * @param {Object} disk
 * @returns {Generator}
 */
function* newGpt(out, disk) {
    const free = [];
    for (let n = 1; n <= 128; n++) {
        if (!disk.parts.some((p) => p.num === n)) {
            free.push(n);
        }
    }
    const space = primaryGaps(disk);
    if (!space.length) {
        out('No free sectors available.\n');
        return;
    }
    const num = yield* askFree(out, free);
    yield* addPartition(out, disk, space, {num, type: '20'});
}

/**
 * Choose an existing partition.
 *
 * @param {Function} out
 * @param {Object} disk
 * @returns {Generator} the partition, or null when there is none
 */
function* pickPartition(out, disk) {
    if (!disk.parts.length) {
        out('No partition is defined yet!\n');
        return null;
    }
    const nums = disk.parts.map((p) => p.num);
    const last = nums[nums.length - 1];
    if (nums.length === 1) {
        out(`Selected partition ${last}\n`);
        return disk.parts[0];
    }
    const n = yield* askNumber(out, `Partition number (${ranges(nums)}, default ${last}): `, last,
        (a) => (nums.includes(Number(a)) ? Number(a) : null));
    return disk.parts.find((p) => p.num === n);
}

/**
 * The command d: delete a partition. The extended partition takes the logical ones with it, and the logical partitions
 * after a deleted one move up a number.
 *
 * @param {Function} out
 * @param {Object} disk
 * @returns {Generator}
 */
function* deletePartition(out, disk) {
    const part = yield* pickPartition(out, disk);
    if (!part) {
        return;
    }
    // An answered question leaves a blank line, an automatic choice does not.
    const asked = disk.parts.length > 1;
    disk.parts = disk.parts.filter((p) => p !== part && !(isExtended(disk, part) && p.num > 4));
    disk.parts.filter((p) => disk.label !== 'gpt' && p.num > 4).forEach((p, i) => {
        p.num = 5 + i;
    });
    out(`${asked ? '\n' : ''}Partition ${part.num} has been deleted.\n`);
}

/**
 * The list of the known partition types.
 *
 * @param {Object} disk
 * @returns {string}
 */
const typeList = (disk) => {
    const gpt = disk.label === 'gpt';
    const rows = Object.entries(gpt ? GPT_TYPES : DOS_TYPES).map(([k, v]) => `${k.padStart(gpt ? 3 : 2)} ${gpt ? '' : ' '}${v}\n`);
    const aliases = Object.entries(gpt ? GPT_ALIASES : DOS_ALIASES).map(([k, v]) => `   ${k.padEnd(14)} - ${v.toUpperCase()}\n`);
    return `${rows.join('')}\nAliases:\n${aliases.join('')}`;
};

/**
 * The command t: change the type of a partition.
 *
 * @param {Function} out
 * @param {Object} disk
 * @returns {Generator}
 */
function* changeType(out, disk) {
    const part = yield* pickPartition(out, disk);
    if (!part) {
        return;
    }
    const gpt = disk.label === 'gpt';
    const types = gpt ? GPT_TYPES : DOS_TYPES;
    const aliases = gpt ? GPT_ALIASES : DOS_ALIASES;
    const prompt = gpt ? 'Partition type or alias (type L to list all): ' : 'Hex code or alias (type L to list all): ';
    for (;;) {
        const answer = (yield prompt).trim().toLowerCase();
        if (answer === 'l') {
            out(typeList(disk));
            continue;
        }
        const id = aliases[answer] || (types[answer] ? answer : null);
        if (gpt && (!id || id === part.type)) {
            out(`Type of partition ${part.num} is unchanged: ${types[part.type]}.\n`);
            return;
        }
        if (id) {
            if (!gpt && isExtended(disk, part) !== isExtended(disk, {type: id})) {
                out('You cannot change a partition into an extended one or vice versa. Delete it first.\n');
                return;
            }
            out(`Changed type of partition '${types[part.type]}' to '${types[id]}'.\n`);
            part.type = id;
            return;
        }
    }
}

const COMMON_HELP = '\n  Generic\n   d   delete a partition\n   l   list known partition types\n' +
    '   n   add a new partition\n   p   print the partition table\n   t   change a partition type\n\n  Misc\n' +
    '   m   print this menu\n\n  Save & Exit\n   w   write table to disk and exit\n   q   quit without saving changes\n\n' +
    '  Create a new label\n   g   create a new empty GPT partition table\n' +
    '   o   create a new empty MBR (DOS) partition table\n\n';

/**
 * The command w: write the table, unless it would take a mounted partition or active swap away.
 *
 * @param {Object} disks
 * @param {Object} disk
 * @param {Object} edit the table in memory
 * @param {Function} out
 * @returns {boolean} written
 */
const write = (disks, disk, edit, out) => {
    const used = disks.devices().filter((d) => d.disk === disk && d.part && disks.mountpoint(d));
    const same = (d) => edit.parts.some((p) => p.num === d.part.num && p.start === d.part.start &&
        p.sectors === d.part.sectors);
    if (!used.every(same)) {
        out('fdisk: failed to write disklabel: Device or resource busy\n\n');
        return false;
    }
    Object.assign(disk, {id: edit.id, label: edit.label, parts: edit.parts});
    disks.sync();
    out('The partition table has been altered.\nCalling ioctl() to re-read partition table.\nSyncing disks.\n\n');
    return true;
};

/**
 * A session of fdisk: yields prompts and receives the answers. Changes stay in memory until w.
 *
 * @param {Object} disks
 * @param {Object} disk
 * @param {Function} out
 * @returns {Generator} returns the exit status
 */
function* fdiskSession(disks, disk, out) {
    const blank = () => digits(`label ${disk.name} ${++disks.serial}`).slice(0, 8);
    const edit = {id: disk.id, label: disk.label, sectors: disk.sectors, name: disk.name,
        parts: disk.parts.map((p) => Object.assign({}, p))};
    const create = (label) => {
        Object.assign(edit, {label, parts: [],
            id: label === 'gpt' ? guid(`label ${disk.name} ${++disks.serial}`) : blank()});
        out(label === 'gpt' ? `Created a new GPT disklabel (GUID: ${edit.id}).\n`
            : `Created a new DOS (MBR) disklabel with disk identifier 0x${edit.id}.\n`);
        if (disk.id && disk.label !== label) {
            out(`The device contains '${disk.label}' signature and it will be removed by a write command. ` +
                'See fdisk(8) man page and --wipe option for more details.\n');
        }
    };
    out('\nWelcome to fdisk (util-linux 2.39.3).\nChanges will remain in memory only, until you decide to write them.\n' +
        'Be careful before using the write command.\n\n');
    if (disks.devices().some((d) => d.disk === disk && disks.mountpoint(d))) {
        out('This disk is currently in use - repartitioning is probably a bad idea.\n' +
            'It\'s recommended to umount all file systems, and swapoff all swap\npartitions on this disk.\n\n');
    }
    if (!edit.id) {
        out('Device does not contain a recognized partition table.\n');
        create('dos');
    }
    out('\n');
    for (;;) {
        const command = (yield 'Command (m for help): ').trim();
        const gpt = edit.label === 'gpt';
        if (command === 'q') {
            out('\n');
            return 0;
        }
        if (command === 'w') {
            if (write(disks, disk, edit, out)) {
                return 0;
            }
            continue;
        }
        if (command === 'm') {
            out(`\nHelp:\n${gpt ? '' : '\n  DOS (MBR)\n   a   toggle a bootable flag\n'}${COMMON_HELP}`);
            continue;
        }
        if (command === 'p') {
            out(`${printDisk(edit)}\n`);
            continue;
        }
        if (command === 'n') {
            yield* (gpt ? newGpt : newDos)(out, edit);
        } else if (command === 'd') {
            yield* deletePartition(out, edit);
        } else if (command === 't') {
            yield* changeType(out, edit);
        } else if (command === 'a' && !gpt) {
            const part = yield* pickPartition(out, edit);
            if (part) {
                part.boot = !part.boot;
                out(`The bootable flag on partition ${part.num} is ${part.boot ? 'enabled' : 'disabled'} now.\n`);
            }
        } else if (command === 'l') {
            out(typeList(edit));
        } else if (command === 'o') {
            create('dos');
        } else if (command === 'g') {
            create('gpt');
        } else if (command !== '') {
            out(`${command[0]}: unknown command\n`);
        }
        out('\n');
    }
}

export const fdisk = (ctx) => {
    const disks = ctx.shell.disks;
    const list = ctx.args.includes('-l') || ctx.args.includes('--list');
    const bad = ctx.args.find((a) => a.startsWith('-') && a !== '-l' && a !== '--list');
    const names = ctx.args.filter((a) => !a.startsWith('-'));
    if (bad || (!list && names.length !== 1)) {
        ctx.err('fdisk: bad usage\nTry \'fdisk --help\' for more information.\n');
        return 1;
    }
    const root = ctx.shell.vfs.uid === 0;
    if (list && !names.length) {
        if (root) {
            ctx.out(disks.disks.map(printDisk).join('\n\n'));
        }
        return 0;
    }
    let code = 0;
    for (const name of names) {
        const d = disks.find(name);
        if (!d || !root) {
            ctx.err(`fdisk: cannot open ${name}: ${d ? 'Permission denied' : 'No such file or directory'}\n`);
            code = 1;
        } else if (d.part) {
            ctx.err(`fdisk: ${name}: ShellLab partitions only whole disks (/dev/${d.disk.name}).\n`);
            code = 1;
        } else if (list) {
            ctx.out(printDisk(d.disk));
        } else if (d.disk.name === 'sda') {
            ctx.err('fdisk: /dev/sda holds the running system; practise on /dev/sdb.\n');
            code = 1;
        } else {
            code = interact(ctx, (out) => fdiskSession(disks, d.disk, out));
        }
    }
    return code;
};
