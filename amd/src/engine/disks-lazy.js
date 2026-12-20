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
 * The simulated disks of the machine: the system disk /dev/sda and the empty disk /dev/sdb, the file systems and swap
 * areas on their partitions and the mounts in the virtual file system. The partition tables are edited in
 * partitions.js. Sizes of free space are estimates.
 *
 * @module     filter_shelllab/engine/disks-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {interact} from './interact-lazy';
import {byteLength} from './vfs-lazy';
import {fileKb} from './quota-lazy';
import {FIRST, SECTOR, UNIT, digits, fdisk, guid, humanSize, isExtended, table} from './partitions-lazy';
import {SWAPFILE, SWAPFILE_KIB, swapCommands} from './swap-lazy';

export {humanSize};

export const FSTAB = '/etc/fstab';

/**
 * A UUID of a file system.
 *
 * @param {string} type ext4, vfat or swap
 * @param {string} seed
 * @returns {string}
 */
const uuidOf = (type, seed) => {
    const h = digits(seed);
    if (type === 'vfat') {
        return `${h.slice(0, 4)}-${h.slice(4, 8)}`.toUpperCase();
    }
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/**
 * The size in sectors of "500M", "1G" or "300K"; null when the text is not a size.
 *
 * @param {string} text
 * @returns {number|null}
 */
export const sizeSectors = (text) => {
    const m = /^([0-9]{1,9})([KMGT])$/i.exec(String(text));
    return m ? Number(m[1]) * UNIT[m[2].toUpperCase()] / SECTOR : null;
};

/**
 * The name of a device without /dev/.
 *
 * @param {string} path
 * @returns {string}
 */
const short = (path) => String(path).replace(/^\/dev\//, '');

/** The disks, their file systems and the mounts. */
export class Disks {
    /**
     * @param {Object} sh the Shell
     */
    constructor(sh) {
        this.sh = sh;
        this.serial = 0;
        this.disks = [
            {name: 'sda', minor: 0, sectors: 41943040, id: '8f3a1c52', label: 'dos',
                parts: [{num: 1, start: FIRST, sectors: 41940992, type: '83', boot: true}]},
            {name: 'sdb', minor: 16, sectors: 4194304, id: null, label: 'dos', parts: []},
        ];
        // File systems by "disk:first sector", so that a partition made again at the same place finds its data.
        this.fs = new Map();
        const root = {type: 'ext4', label: '', uuid: uuidOf('ext4', 'root'), sectors: 41940992, system: true};
        this.fs.set(`sda:${FIRST}`, root);
        this.mounts = [];
        // The active swap areas; the swap file of the system is one from the start.
        this.swapfile = {type: 'swap', label: '', uuid: uuidOf('swap', 'swapfile')};
        this.swaps = [{name: SWAPFILE, fs: this.swapfile, kib: SWAPFILE_KIB, prio: -2}];
    }

    /**
     * Create the device files and the table of file systems.
     */
    install() {
        const vfs = this.sh.vfs;
        const saved = [vfs.uid, vfs.gid];
        vfs.uid = 0;
        vfs.gid = 0;
        try {
            if (!vfs.exists(FSTAB, '/')) {
                const node = vfs.writeFile(FSTAB, '/', '');
                vfs.setSystemContent(node, '# /etc/fstab: static file system information.\n#\n' +
                    '# <file system> <mount point> <type> <options> <dump> <pass>\n' +
                    `UUID=${this.fs.get(`sda:${FIRST}`).uuid} / ext4 errors=remount-ro 0 1\n` +
                    `${SWAPFILE} none swap sw 0 0\n`);
                node.mode = 0o644;
            }
            if (!vfs.exists(SWAPFILE, '/')) {
                const node = vfs.writeFile(SWAPFILE, '/', '');
                vfs.setSystemContent(node, '');
                node.mode = 0o600;
            }
        } finally {
            [vfs.uid, vfs.gid] = saved;
        }
        this.sync();
    }

    /**
     * Keep the block device files of /dev in step with the partition tables.
     */
    sync() {
        const vfs = this.sh.vfs;
        const saved = [vfs.uid, vfs.gid];
        vfs.uid = 0;
        vfs.gid = 0;
        try {
            const dev = vfs.get('/dev', '/');
            const wanted = new Set(this.devices().map((d) => d.name));
            for (const [name, node] of [...dev.children]) {
                if (node.device === 'block' && !wanted.has(name)) {
                    vfs.detach(dev, name);
                }
            }
            for (const name of wanted) {
                if (!dev.children.has(name)) {
                    const node = vfs.writeFile(`/dev/${name}`, '/', '');
                    node.mode = 0o660;
                    node.device = 'block';
                }
            }
        } finally {
            [vfs.uid, vfs.gid] = saved;
        }
    }

    /**
     * Every disk and partition.
     *
     * @returns {Array<{name: string, disk: Object, part: Object|null}>}
     */
    devices() {
        const out = [];
        for (const disk of this.disks) {
            out.push({name: disk.name, disk, part: null});
            for (const part of disk.parts) {
                out.push({name: `${disk.name}${part.num}`, disk, part});
            }
        }
        return out;
    }

    /**
     * The device of a path like /dev/sdb1.
     *
     * @param {string} path
     * @returns {Object|null}
     */
    find(path) {
        if (!String(path).startsWith('/dev/')) {
            return null;
        }
        return this.devices().find((d) => d.name === short(path)) || null;
    }

    /**
     * The file system of a device.
     *
     * @param {Object} d device
     * @returns {Object|null}
     */
    fsOf(d) {
        if (!d.part || isExtended(d.disk, d.part)) {
            return null;
        }
        const fs = this.fs.get(`${d.disk.name}:${d.part.start}`);
        return fs && fs.sectors <= d.part.sectors ? fs : null;
    }

    /**
     * Is the device an extended partition?
     *
     * @param {Object} d device
     * @returns {boolean}
     */
    isExtended(d) {
        return !!d.part && isExtended(d.disk, d.part);
    }

    /**
     * The lines of /etc/fstab.
     *
     * @returns {Array<{source: string, target: string, type: string, options: string[]}>}
     */
    fstab() {
        return readFstab(this.sh);
    }

    /**
     * What swapon and swapoff mean by a source: a partition or the swap file.
     *
     * @param {string} source a path, UUID=… or LABEL=…
     * @returns {{name: string, fs: Object|null, kib: number}|null} fs is null when there is no swap area on it
     */
    swapArea(source) {
        if (source === SWAPFILE) {
            return {name: SWAPFILE, fs: this.swapfile, kib: SWAPFILE_KIB};
        }
        const d = resolve(this, source);
        if (!d) {
            return null;
        }
        const fs = this.fsOf(d);
        const swap = fs && fs.type === 'swap' ? fs : null;
        return {name: `/dev/${d.name}`, fs: swap, kib: swap ? swap.sectors / 2 - 4 : 0};
    }

    /**
     * The priority of the next swap area: -2, -3 and so on.
     *
     * @returns {number}
     */
    nextPriority() {
        return Math.min(-1, ...this.swaps.map((s) => s.prio)) - 1;
    }

    /**
     * KiB of all active swap areas.
     *
     * @returns {number}
     */
    swapTotal() {
        return this.swaps.reduce((sum, s) => sum + s.kib, 0);
    }

    /**
     * Put a new, empty file system on a partition.
     *
     * @param {Object} d device of a partition
     * @param {string} type ext4, vfat or swap
     * @param {string} label
     * @returns {Object} the file system
     */
    format(d, type, label) {
        const vfs = this.sh.vfs;
        const saved = [vfs.uid, vfs.gid];
        vfs.uid = 0;
        vfs.gid = 0;
        try {
            const root = vfs.makeNode('dir', 0o755, null);
            root.parent = root;
            if (type === 'ext4') {
                const lost = vfs.makeNode('dir', 0o700, null);
                lost.parent = root;
                root.children.set('lost+found', lost);
            }
            const fs = {type, label, uuid: uuidOf(type, `${d.name} ${++this.serial}`), sectors: d.part.sectors, root};
            this.fs.set(`${d.disk.name}:${d.part.start}`, fs);
            return fs;
        } finally {
            [vfs.uid, vfs.gid] = saved;
        }
    }

    /**
     * The mount of a device, the newest first.
     *
     * @param {Object} fs
     * @returns {Object|null}
     */
    mountOfFs(fs) {
        return [...this.mounts].reverse().find((m) => m.fs === fs) || null;
    }

    /**
     * Where a device is mounted, "[SWAP]" for active swap, or an empty string.
     *
     * @param {Object} d device
     * @returns {string}
     */
    mountpoint(d) {
        const fs = this.fsOf(d);
        if (!fs) {
            return '';
        }
        if (fs.system) {
            return '/';
        }
        if (this.swaps.some((s) => s.fs === fs)) {
            return '[SWAP]';
        }
        const m = this.mountOfFs(fs);
        return m ? this.sh.vfs.pathOf(m.node) : '';
    }

    /**
     * Show the files of a file system in a directory.
     *
     * @param {string} device name without /dev/
     * @param {Object} fs
     * @param {Object} node directory
     * @param {string} options ro or rw
     */
    attach(device, fs, node, options) {
        const keys = ['children', 'mode', 'uid', 'gid', 'mtime', 'acl', 'defaultAcl'];
        const under = {};
        for (const key of keys) {
            under[key] = node[key];
            node[key] = fs.root[key];
        }
        node.children.forEach((child) => {
            child.parent = node;
        });
        node.mounted = (node.mounted || 0) + 1;
        this.mounts.push({device, fs, node, under, options});
    }

    /**
     * Take a mounted file system out of its directory.
     *
     * @param {Object} m mount
     */
    release(m) {
        const node = m.node;
        for (const key of Object.keys(m.under)) {
            m.fs.root[key] = node[key];
            node[key] = m.under[key];
        }
        m.fs.root.children.forEach((child) => {
            child.parent = m.fs.root;
        });
        node.mounted--;
        this.mounts.splice(this.mounts.indexOf(m), 1);
    }

    /**
     * Is the mount in use: the working directory or another mount inside it?
     *
     * @param {Object} m
     * @returns {boolean}
     */
    busy(m) {
        const path = this.sh.vfs.pathOf(m.node);
        const inside = (other) => other === path || other.startsWith(`${path}/`);
        return inside(this.sh.cwd) || this.mounts.some((o) => o !== m && inside(this.sh.vfs.pathOf(o.node)));
    }

    /**
     * Size, used and available KiB of a mounted file system.
     *
     * @param {Object} fs
     * @returns {{total: number, used: number, free: number}}
     */
    usage(fs) {
        const kb = fs.sectors / 2;
        const ext = fs.type === 'ext4';
        const total = Math.floor(kb * (ext ? 0.904 : 0.998) / 4) * 4;
        const m = fs.system ? null : this.mountOfFs(fs);
        let root = m ? m.node : fs.root;
        if (fs.system) {
            root = this.sh.vfs.root;
        }
        const mounted = new Set(this.mounts.map((x) => x.node));
        const sum = (node) => {
            if (node.type === 'file') {
                return node.device || node.system ? 0 : fileKb(byteLength(node.content));
            }
            if (node.type !== 'dir') {
                return 0;
            }
            let n = 0;
            node.children.forEach((child) => {
                n += mounted.has(child) ? 4 : sum(child) + (child.type === 'dir' ? 4 : 0);
            });
            return n;
        };
        let base = 4;
        if (fs.system) {
            base = 3481600;
        } else if (ext) {
            base = 24;
        }
        const own = fs.system ? sum(root) : Math.max(0, sum(root) - (root.children.has('lost+found') ? 4 : 0));
        const used = Math.min(total, base + own);
        const reserved = ext ? Math.floor(total * 0.077 / 4) * 4 : 0;
        return {total, used, free: Math.max(0, total - used - reserved)};
    }

    /**
     * The mounted file system that holds a node.
     *
     * @param {Object} node
     * @returns {{device: string, fs: Object, path: string}}
     */
    holding(node) {
        const vfs = this.sh.vfs;
        let n = node;
        const newest = [...this.mounts].reverse();
        const isHere = (x) => x.node === n;
        while (n !== vfs.root) {
            const m = newest.find(isHere);
            if (m) {
                return {device: m.device, fs: m.fs, path: vfs.pathOf(n)};
            }
            n = n.parent;
        }
        return {device: 'sda1', fs: this.fs.get(`sda:${FIRST}`), path: '/'};
    }

    /**
     * Set the starting state of a scenario: disk name => partitions {size, fstype, label}.
     *
     * @param {Object} config
     */
    setup(config) {
        for (const disk of this.disks.slice(1)) {
            const list = config && Array.isArray(config[disk.name]) ? config[disk.name].slice(0, 4) : [];
            let start = FIRST;
            for (const p of list) {
                const room = disk.sectors - start;
                const sectors = Math.min(room, (p && sizeSectors(p.size)) || room);
                if (!p || sectors < FIRST) {
                    break;
                }
                disk.id = disk.id || digits(`label ${disk.name}`).slice(0, 8);
                const type = {vfat: 'c', swap: '82'}[p.fstype] || '83';
                const part = {num: disk.parts.length + 1, start, sectors, type};
                disk.parts.push(part);
                if (['ext4', 'vfat', 'swap'].includes(p.fstype)) {
                    const label = typeof p.label === 'string' ? p.label.slice(0, 16) : '';
                    this.format({name: `${disk.name}${part.num}`, disk, part}, p.fstype, label);
                }
                start += sectors;
            }
        }
        this.sync();
    }

    /**
     * The partitions for the snapshot of an attempt.
     *
     * @returns {Object[]}
     */
    list() {
        return this.devices().filter((d) => d.part).map((d) => {
            const fs = this.fsOf(d);
            return {device: `/dev/${d.name}`, table: d.disk.label, sectors: d.part.sectors, type: d.part.type,
                fstype: fs ? fs.type : '', label: fs ? fs.label : '', uuid: fs ? fs.uuid : '', mountpoint: this.mountpoint(d)};
        });
    }
}

const lsblk = (ctx) => {
    const disks = ctx.shell.disks;
    let filesystems = false;
    const names = [];
    for (const a of ctx.args) {
        if (a === '-f' || a === '--fs') {
            filesystems = true;
        } else if (a.startsWith('-')) {
            ctx.err(a.startsWith('--') ? `lsblk: unrecognized option '${a}'\n` : `lsblk: invalid option -- '${a[1]}'\n`);
            ctx.err("Try 'lsblk --help' for more information.\n");
            return 1;
        } else {
            names.push(a);
        }
    }
    let code = 0;
    let list = disks.devices();
    if (names.length) {
        list = [];
        for (const name of names) {
            const d = disks.find(name);
            if (!d) {
                ctx.err(`lsblk: ${name}: not a block device\n`);
                code = 32;
                continue;
            }
            list.push(...disks.devices().filter((x) => x === d || x.name === d.name || (!d.part && x.disk === d.disk)));
        }
        if (!list.length) {
            return code;
        }
    }
    const tree = (d) => {
        if (!d.part || !list.some((x) => !x.part && x.disk === d.disk)) {
            return d.name;
        }
        return `${d.part === d.disk.parts[d.disk.parts.length - 1] ? '└─' : '├─'}${d.name}`;
    };
    const rows = list.map((d) => {
        const point = disks.mountpoint(d);
        if (filesystems) {
            const fs = disks.fsOf(d);
            const use = fs && point && fs.type !== 'swap' ? disks.usage(fs) : null;
            let version = '';
            if (fs) {
                version = {ext4: '1.0', swap: '1'}[fs.type] || 'FAT32';
            }
            return [tree(d), fs ? fs.type : '', version, fs ? fs.label : '', fs ? fs.uuid : '',
                use ? humanSize(use.free * 1024) : '', use ? `${Math.round(use.used * 100 / use.total)}%` : '', point];
        }
        const minor = d.disk.minor + (d.part ? d.part.num : 0);
        return [tree(d), `${'8'.padStart(3)}:${String(minor).padEnd(3)}`, '0',
            disks.isExtended(d) ? '1K' : humanSize((d.part || d.disk).sectors * SECTOR), '0', d.part ? 'part' : 'disk', point];
    });
    if (filesystems) {
        ctx.out(table(['NAME', 'FSTYPE', 'FSVER', 'LABEL', 'UUID', 'FSAVAIL', 'FSUSE%', 'MOUNTPOINTS'], rows, [],
            [false, false, false, false, false, true, true, false]));
    } else {
        const size = Math.max(4, ...rows.map((r) => r[3].length + 1));
        ctx.out(table(['NAME', 'MAJ:MIN', 'RM', 'SIZE', 'RO', 'TYPE', 'MOUNTPOINTS'], rows, [0, 0, 0, size],
            [false, false, true, true, true, false, false]));
    }
    return code;
};

/**
 * The PARTUUID of a partition.
 *
 * @param {Object} d device of a partition
 * @returns {string}
 */
const partUuid = (d) => (d.disk.label === 'gpt' ? (d.part.uuid || guid(`part ${d.name}`)).toLowerCase()
    : `${d.disk.id}-${String(d.part.num).padStart(2, '0')}`);

const blkid = (ctx) => {
    const disks = ctx.shell.disks;
    const names = ctx.args.filter((a) => !a.startsWith('-'));
    const list = names.length ? names.map((n) => disks.find(n)).filter((d) => d) : disks.devices();
    let found = false;
    for (const d of list) {
        let tags = '';
        if (!d.part) {
            // Without arguments only the partitions are listed.
            if (!names.length || !d.disk.id) {
                continue;
            }
            tags = ` PTUUID="${d.disk.id.toLowerCase()}" PTTYPE="${d.disk.label}"`;
        } else {
            const fs = disks.fsOf(d);
            if (fs) {
                const block = {ext4: ' BLOCK_SIZE="4096"', vfat: ' BLOCK_SIZE="512"'}[fs.type] || '';
                tags = (fs.label ? ` LABEL="${fs.label}"` : '') + ` UUID="${fs.uuid}"${block} TYPE="${fs.type}"`;
            }
            tags += ` PARTUUID="${partUuid(d)}"`;
        }
        found = true;
        ctx.out(`/dev/${d.name}:${tags}\n`);
    }
    return found ? 0 : 2;
};

/**
 * The messages of mke2fs while it creates a file system.
 *
 * @param {Object} fs
 * @returns {string}
 */
const mke2fsReport = (fs) => {
    const blocks = Math.floor(fs.sectors / 8);
    const groups = Math.ceil(blocks / 32768);
    const backups = [];
    for (let g = 1; g < groups; g++) {
        const power = (base) => {
            let n = base;
            while (n < g) {
                n *= base;
            }
            return n === g;
        };
        if (g === 1 || power(3) || power(5) || power(7)) {
            backups.push(g * 32768);
        }
    }
    const journal = [[32768, 1024], [262144, 4096], [524288, 8192], [Infinity, 16384]].find(([limit]) => blocks < limit)[1];
    // One inode for every 4 KiB below 512 MiB, else for every 16 KiB.
    const inodes = blocks < 131072 ? blocks : Math.ceil(blocks / 4 / groups / 16) * 16 * groups;
    return `Creating filesystem with ${blocks} 4k blocks and ${inodes} inodes\nFilesystem UUID: ${fs.uuid}\n` +
        (backups.length ? `Superblock backups stored on blocks: \n\t${backups.join(', ')}\n` : '') +
        `\nAllocating group tables: done                            \nWriting inode tables: done                            \n` +
        `Creating journal (${journal} blocks): done\n` +
        'Writing superblocks and filesystem accounting information: done\n\n';
};

/**
 * Create a file system, for mkfs, mkfs.ext4 and mkfs.vfat.
 *
 * @param {Object} ctx
 * @param {string} type ext4 or vfat
 * @param {string[]} args
 * @returns {number}
 */
const makeFs = (ctx, type, args) => {
    const disks = ctx.shell.disks;
    const ext = type === 'ext4';
    const banner = ext ? 'mke2fs 1.47.0 (5-Feb-2023)\n' : 'mkfs.fat 4.2 (2021-01-31)\n';
    let label = '';
    let force = false;
    let quiet = false;
    const names = [];
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === (ext ? '-L' : '-n')) {
            label = String(args[++i] || '').slice(0, ext ? 16 : 11);
        } else if (ext && a === '-F') {
            force = true;
        } else if (ext && a === '-q') {
            quiet = true;
        } else if (!ext && a === '-F') {
            i++;
        } else if (a.startsWith('-')) {
            ctx.err(`${ctx.name}: invalid option -- '${a.slice(1)}'\n`);
            return 1;
        } else {
            names.push(a);
        }
    }
    if (names.length !== 1) {
        ctx.err(`Usage: ${ctx.name} [-${ext ? 'qF] [-L' : 'F 32] [-n'} label] device\n`);
        return 1;
    }
    const name = names[0];
    const d = disks.find(name);
    const head = () => {
        if (!quiet) {
            ctx.out(banner);
        }
    };
    const fail = (text) => {
        head();
        ctx.err(text);
        return 1;
    };
    if (!d) {
        return fail(ext ? `The file ${name} does not exist and no size was specified.\n`
            : `mkfs.vfat: unable to open ${name}: No such file or directory\n`);
    }
    if (ctx.shell.vfs.uid !== 0) {
        return fail(ext ? `${name}: Permission denied while trying to determine filesystem size\n`
            : `mkfs.vfat: unable to open ${name}: Permission denied\n`);
    }
    if (disks.mountpoint(d) === '[SWAP]') {
        return fail(`${name} is apparently in use by the system; will not make a filesystem here!\n`);
    }
    if (disks.isExtended(d)) {
        return fail(`${ctx.name}: ${name} is an extended partition; format a logical partition (/dev/${d.disk.name}5).\n`);
    }
    if (disks.mountpoint(d) || (!d.part && d.disk.parts.some((p) => disks.mountpoint({disk: d.disk, part: p})))) {
        return fail(ext ? `${name} is mounted; will not make a filesystem here!\n` : `mkfs.vfat: ${name} contains a mounted ` +
            'filesystem.\n');
    }
    if (!d.part) {
        return fail(`${ctx.name}: ${name} is a whole disk. Create a partition with fdisk and format the partition.\n`);
    }
    const old = disks.fsOf(d);
    const format = (out) => {
        const fs = disks.format(d, type, label);
        if (ext && !quiet) {
            out(mke2fsReport(fs));
        }
    };
    head();
    if (ext && old && !force) {
        ctx.out(`${name} contains a ${old.type} file system${old.label ? ` labelled '${old.label}'` : ''}\n`);
        if (ctx.reader.terminal) {
            return interact(ctx, function* confirm(out) {
                const answer = yield 'Proceed anyway? (y,N) ';
                if (!/^\s*y/i.test(answer)) {
                    return 1;
                }
                format(out);
                return 0;
            });
        }
    }
    format(ctx.out);
    return 0;
};

const mkfs = (ctx) => {
    const args = ctx.args.slice();
    let type = 'ext2';
    if (args[0] === '-t') {
        type = args[1];
        args.splice(0, 2);
    }
    if (type !== 'ext4' && type !== 'vfat') {
        ctx.err(`mkfs: ShellLab creates only ext4 and vfat file systems (mkfs -t ext4 DEVICE).\n`);
        return 1;
    }
    return makeFs(ctx, type, args);
};

/**
 * The lines of /etc/fstab.
 *
 * @param {Object} sh
 * @returns {Array<{source: string, target: string, type: string, options: string[]}>}
 */
const readFstab = (sh) => {
    let text = '';
    try {
        const node = sh.vfs.get(FSTAB, '/');
        text = node.type === 'file' ? node.content : '';
    } catch (e) {
        return [];
    }
    return text.split('\n').map((line) => line.trim()).filter((line) => line && line[0] !== '#').map((line) => {
        const [source, target = '', type = 'auto', options = 'defaults'] = line.split(/\s+/);
        return {source, target, type, options: options.split(',')};
    });
};

/**
 * The device a source like /dev/sdb1, UUID=… or LABEL=… names.
 *
 * @param {Object} disks
 * @param {string} source
 * @returns {Object|null}
 */
const resolve = (disks, source) => {
    const m = /^(UUID|LABEL)=("?)(.*)\2$/.exec(source);
    if (!m) {
        return disks.find(source);
    }
    return disks.devices().find((d) => {
        const fs = disks.fsOf(d);
        return fs && (m[1] === 'UUID' ? fs.uuid : fs.label) === m[3];
    }) || null;
};

/**
 * Mount one source on one directory.
 *
 * @param {Object} ctx
 * @param {string} source
 * @param {string} target as typed
 * @param {string} type ext4, vfat or auto
 * @param {boolean} readOnly
 * @returns {number} exit status
 */
const mountOne = (ctx, source, target, type, readOnly) => {
    const sh = ctx.shell;
    const disks = sh.disks;
    const fail = (text) => {
        ctx.err(`mount: ${target}: ${text}.\n       dmesg(1) may have more information after failed mount system call.\n`);
        return 32;
    };
    let node = null;
    try {
        node = sh.vfs.get(target, sh.cwd);
    } catch (e) {
        node = null;
    }
    if (!node || node.type !== 'dir') {
        return fail(node ? 'mount point is not a directory' : 'mount point does not exist');
    }
    const d = resolve(disks, source);
    if (!d) {
        return fail(`special device ${source} does not exist`);
    }
    const fs = disks.fsOf(d);
    if (fs && fs.type === 'swap') {
        return fail("unknown filesystem type 'swap'");
    }
    if (!fs || (type !== 'auto' && type !== fs.type)) {
        return fail(`wrong fs type, bad option, bad superblock on /dev/${d.name}, missing codepage or helper program, ` +
            'or other error');
    }
    const at = disks.mountpoint(d);
    if (at) {
        return fail(`/dev/${d.name} already mounted on ${at}`);
    }
    if (node === sh.vfs.root) {
        return fail('ShellLab cannot mount over the root directory');
    }
    disks.attach(d.name, fs, node, readOnly ? 'ro' : 'rw');
    return 0;
};

/**
 * The list of mounted file systems, as mount without arguments prints it.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const listMounts = (ctx) => {
    const sh = ctx.shell;
    ctx.out('/dev/sda1 on / type ext4 (rw,relatime,errors=remount-ro)\n');
    for (const m of sh.disks.mounts) {
        ctx.out(`/dev/${m.device} on ${sh.vfs.pathOf(m.node)} type ${m.fs.type} (${m.options},relatime)\n`);
    }
    return 0;
};

const mount = (ctx) => {
    const sh = ctx.shell;
    let type = 'auto';
    let all = false;
    let readOnly = false;
    let verbose = false;
    const args = [];
    // Flags may be combined, as in mount -av.
    const given = ctx.args.reduce((all, a) => all.concat(/^-[arv]{2,}$/.test(a) ? [...a.slice(1)].map((c) => `-${c}`) : a), []);
    for (let i = 0; i < given.length; i++) {
        const a = given[i];
        if (a === '-t') {
            type = given[++i] || 'auto';
        } else if (a === '-o') {
            readOnly = String(given[++i]).split(',').includes('ro');
        } else if (a === '-r') {
            readOnly = true;
        } else if (a === '-a' || a === '--all') {
            all = true;
        } else if (a === '-v') {
            verbose = true;
        } else if (a.startsWith('-')) {
            ctx.err(`mount: invalid option -- '${a.slice(1)}'\nTry 'mount --help' for more information.\n`);
            return 1;
        } else {
            args.push(a);
        }
    }
    if (!all && !args.length) {
        return listMounts(ctx);
    }
    if (sh.vfs.uid !== 0) {
        ctx.err(`mount: ${args[args.length - 1] || FSTAB}: must be superuser to use mount.\n` +
            '       dmesg(1) may have more information after failed mount system call.\n');
        return 32;
    }
    const entries = readFstab(sh);
    if (all) {
        let code = 0;
        for (const e of entries) {
            if (e.target === '/' || e.type === 'swap' || e.options.includes('noauto')) {
                if (verbose) {
                    ctx.out(`${e.target.padEnd(25)}: ignored\n`);
                }
                continue;
            }
            const d = resolve(sh.disks, e.source);
            const done = d && sh.disks.mountpoint(d) === normal(sh, e.target);
            const failed = done ? 0 : mountOne(ctx, e.source, e.target, e.type, e.options.includes('ro'));
            if (verbose && !failed) {
                ctx.out(`${e.target.padEnd(25)}: ${done ? 'already mounted' : 'successfully mounted'}\n`);
            }
            code = failed || code;
        }
        return code;
    }
    if (args.length === 1) {
        const want = normal(sh, args[0]);
        const e = entries.find((x) => x.source === args[0] || normal(sh, x.target) === want);
        if (!e) {
            ctx.err(`mount: ${args[0]}: can't find in ${FSTAB}.\n`);
            return 1;
        }
        return mountOne(ctx, e.source, e.target, e.type, readOnly || e.options.includes('ro'));
    }
    return mountOne(ctx, args[0], args[1], type, readOnly);
};

/**
 * The absolute path of a directory, following links; the text itself when it does not exist.
 *
 * @param {Object} sh
 * @param {string} path
 * @returns {string}
 */
const normal = (sh, path) => {
    try {
        const node = sh.vfs.get(path, sh.cwd);
        return node.type === 'dir' ? sh.vfs.pathOf(node) : path;
    } catch (e) {
        return path;
    }
};

/**
 * Unmount one directory or device.
 *
 * @param {Object} sh
 * @param {string} name as typed
 * @returns {string|null} why it failed
 */
const umountOne = (sh, name) => {
    const disks = sh.disks;
    const d = disks.find(name);
    const path = normal(sh, name);
    const m = [...disks.mounts].reverse().find((x) => (d ? `/dev/${x.device}` === name : sh.vfs.pathOf(x.node) === path));
    if (sh.vfs.uid !== 0) {
        return 'must be superuser to unmount';
    }
    if (path === '/' || (d && disks.mountpoint(d) === '/')) {
        return 'target is busy';
    }
    if (!m) {
        return d || sh.vfs.exists(name, sh.cwd) ? 'not mounted' : 'no mount point specified';
    }
    if (disks.busy(m)) {
        return 'target is busy';
    }
    disks.release(m);
    return null;
};

const umount = (ctx) => {
    const names = ctx.args.filter((a) => !a.startsWith('-'));
    if (!names.length) {
        ctx.err('umount: bad usage\nTry \'umount --help\' for more information.\n');
        return 1;
    }
    let code = 0;
    for (const name of names) {
        const error = umountOne(ctx.shell, name);
        if (error) {
            ctx.err(`umount: ${name}: ${error}.\n`);
            code = 32;
        }
    }
    return code;
};

const df = (ctx) => {
    const sh = ctx.shell;
    const disks = sh.disks;
    let human = false;
    let types = false;
    const names = [];
    for (const a of ctx.args) {
        if (/^-[hT]+$/.test(a) || a === '--human-readable') {
            human = human || a.includes('h');
            types = types || a.includes('T');
        } else if (a.startsWith('-') && a.length > 1) {
            ctx.err(`df: invalid option -- '${a[1]}'\nTry 'df --help' for more information.\n`);
            return 1;
        } else {
            names.push(a);
        }
    }
    let code = 0;
    const found = [];
    if (names.length) {
        for (const name of names) {
            const d = disks.find(name);
            const at = d ? disks.mountpoint(d) : '';
            const point = at.startsWith('/') ? at : '';
            try {
                found.push(disks.holding(sh.vfs.get(point || name, sh.cwd)));
            } catch (e) {
                ctx.err(`df: ${name}: No such file or directory\n`);
                code = 1;
            }
        }
    } else {
        found.push(disks.holding(sh.vfs.root));
        disks.mounts.forEach((m) => found.push({device: m.device, fs: m.fs, path: sh.vfs.pathOf(m.node)}));
    }
    if (!found.length) {
        return code;
    }
    // Sizes of df -h are rounded up, with one decimal below 10.
    const size = (kb) => {
        if (!human) {
            return String(kb);
        }
        if (kb === 0) {
            return '0';
        }
        const units = ['K', 'M', 'G', 'T'];
        let n = kb;
        let i = 0;
        while (n >= 1024) {
            n /= 1024;
            i++;
        }
        return n < 10 ? `${(Math.ceil(n * 10) / 10).toFixed(1)}${units[i]}` : `${Math.ceil(n)}${units[i]}`;
    };
    const head = ['Filesystem', ...(types ? ['Type'] : []), human ? 'Size' : '1K-blocks', 'Used', human ? 'Avail' : 'Available',
        'Use%', 'Mounted on'];
    const rows = found.map((x) => {
        const u = disks.usage(x.fs);
        const percent = u.used + u.free ? Math.ceil(u.used * 100 / (u.used + u.free)) : 0;
        const kind = types ? [x.fs.type] : [];
        return [`/dev/${x.device}`, ...kind, size(u.total), size(u.used), size(u.free), `${percent}%`, x.path];
    });
    const min = [14, ...(types ? [4] : []), 5, 5, 5, 4, 0];
    const right = [false, ...(types ? [false] : []), true, true, true, true, false];
    ctx.out(table(head, rows, min, right));
    return code;
};

export const diskCommands = {
    lsblk, blkid, fdisk, mkfs, mount, umount, df, ...swapCommands,
    'mkfs.ext4': (ctx) => makeFs(ctx, 'ext4', ctx.args),
    'mkfs.vfat': (ctx) => makeFs(ctx, 'vfat', ctx.args),
};
