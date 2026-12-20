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
 * User and group disk quotas as ext4 keeps them: block (KiB, in 4 KiB blocks) and inode limits, soft limits with a
 * grace period and hard limits. The virtual file system is one file system on /dev/sda1.
 *
 * @module     filter_shelllab/engine/quota-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

export const QUOTA_DEVICE = '/dev/sda1';
export const QUOTA_KINDS = ['user', 'group'];
/** Size of a file system block in KiB. */
const BLOCK_KB = 4;
/** Default grace period: 7 days. */
const WEEK = 604800;

/**
 * KiB a file of this many bytes occupies.
 *
 * @param {number} bytes
 * @returns {number}
 */
export const fileKb = (bytes) => Math.ceil(bytes / (BLOCK_KB * 1024)) * BLOCK_KB;

/**
 * KiB a node occupies: directories take one block, short symbolic links none.
 *
 * @param {Object} node
 * @param {Function} byteLength
 * @returns {number}
 */
const nodeKb = (node, byteLength) => {
    if (node.type === 'dir') {
        return BLOCK_KB;
    }
    return node.type === 'file' && !node.device ? fileKb(byteLength(node.content)) : 0;
};

/** The quota records and grace periods of the file system. */
export class Quotas {
    /**
     * @param {Object} vfs
     * @param {Function} byteLength
     */
    constructor(vfs, byteLength) {
        this.vfs = vfs;
        this.byteLength = byteLength;
        this.records = {user: new Map(), group: new Map()};
        this.grace = {user: {block: WEEK, inode: WEEK}, group: {block: WEEK, inode: WEEK}};
        this.active = false;
        /** Seconds spent in sleep. */
        this.slept = 0;
    }

    /**
     * The time grace periods are measured with.
     *
     * @returns {number}
     */
    now() {
        return this.vfs.now() + this.slept;
    }

    /**
     * Every user and group with a limit, for the snapshot of an attempt.
     *
     * @param {Function} nameOf (kind, id) => name
     * @returns {Object[]}
     */
    list(nameOf) {
        const out = [];
        for (const type of QUOTA_KINDS) {
            this.records[type].forEach(({bsoft, bhard, isoft, ihard}, id) => {
                if (bsoft || bhard || isoft || ihard) {
                    out.push({type, name: nameOf(type, id), bsoft, bhard, isoft, ihard});
                }
            });
        }
        return out;
    }

    /**
     * The record of a user or group id; an empty one when there is none.
     *
     * @param {string} kind user or group
     * @param {number} id
     * @returns {Object}
     */
    get(kind, id) {
        return this.records[kind].get(id) || {bsoft: 0, bhard: 0, isoft: 0, ihard: 0, btime: 0, itime: 0};
    }

    /**
     * Set the four limits of a user or group.
     *
     * @param {string} kind
     * @param {number} id
     * @param {Object} limits bsoft, bhard (KiB), isoft, ihard
     */
    set(kind, id, limits) {
        const rec = Object.assign(this.get(kind, id), limits);
        this.records[kind].set(id, rec);
        this.active = true;
        this.sync(kind, rec, this.usageOf(kind, id));
    }

    /**
     * Space (KiB) and inodes of every owner, counting a hard-linked file once.
     *
     * @param {string} kind
     * @returns {Map<number, {kb: number, inodes: number}>}
     */
    usage(kind) {
        const out = new Map();
        const seen = new Set();
        const walk = (node) => {
            if (seen.has(node)) {
                return;
            }
            seen.add(node);
            const id = kind === 'user' ? node.uid : node.gid;
            const u = out.get(id) || {kb: 0, inodes: 0};
            u.kb += nodeKb(node, this.byteLength);
            u.inodes++;
            out.set(id, u);
            if (node.type === 'dir') {
                node.children.forEach(walk);
            }
        };
        walk(this.vfs.root);
        return out;
    }

    /**
     * Usage of one owner.
     *
     * @param {string} kind
     * @param {number} id
     * @returns {{kb: number, inodes: number}}
     */
    usageOf(kind, id) {
        return this.usage(kind).get(id) || {kb: 0, inodes: 0};
    }

    /**
     * Start the grace timers of exceeded soft limits and stop the others.
     *
     * @param {string} kind
     * @param {Object} rec
     * @param {{kb: number, inodes: number}} use
     */
    sync(kind, rec, use) {
        const now = this.now();
        const timer = (over, running, length) => (over ? running || now + length : 0);
        rec.btime = timer(rec.bsoft > 0 && use.kb > rec.bsoft, rec.btime, this.grace[kind].block);
        rec.itime = timer(rec.isoft > 0 && use.inodes > rec.isoft, rec.itime, this.grace[kind].inode);
    }

    /** Bring every timer up to date (after removals and ownership changes). */
    refresh() {
        for (const kind of QUOTA_KINDS) {
            const usage = this.usage(kind);
            this.records[kind].forEach((rec, id) => this.sync(kind, rec, usage.get(id) || {kb: 0, inodes: 0}));
        }
    }

    /**
     * May an owner get more space and inodes? Returns the number of KiB that still fit (0 or more) when the request
     * does not fit, or null when it does; then the grace timers are started. Root is charged but never refused.
     *
     * @param {number} uid owner of the node
     * @param {number} gid group of the node
     * @param {{kb: number, inodes: number}} more
     * @returns {number|null}
     */
    charge(uid, gid, more) {
        if (!this.active) {
            return null;
        }
        const enforce = this.vfs.uid !== 0;
        const now = this.now();
        const accounts = [];
        let room = null;
        for (const [kind, id] of [['user', uid], ['group', gid]]) {
            const rec = this.records[kind].get(id);
            if (!rec) {
                continue;
            }
            const use = this.usageOf(kind, id);
            this.sync(kind, rec, use);
            const after = {kb: use.kb + more.kb, inodes: use.inodes + more.inodes};
            accounts.push([kind, rec, after]);
            if (!enforce) {
                continue;
            }
            const expired = (time) => time > 0 && now >= time;
            const refused = (used, add, soft, hard, time) => add > 0
                && ((hard > 0 && used + add > hard) || (soft > 0 && used + add > soft && expired(time)));
            const noInode = refused(use.inodes, more.inodes, rec.isoft, rec.ihard, rec.itime);
            if (noInode || refused(use.kb, more.kb, rec.bsoft, rec.bhard, rec.btime)) {
                let limit = rec.bhard > 0 ? rec.bhard : Infinity;
                if (rec.bsoft > 0 && expired(rec.btime)) {
                    limit = Math.min(limit, rec.bsoft);
                }
                const free = noInode ? 0 : Math.max(0, limit - use.kb);
                room = room === null ? free : Math.min(room, free);
            }
        }
        if (room === null) {
            accounts.forEach(([kind, rec, after]) => this.sync(kind, rec, after));
        }
        return room;
    }
}
