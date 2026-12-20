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
 * Virtual POSIX file system: directories, files and symbolic links with owners, rwx permissions and quotas.
 *
 * Permission bits are bit masks, so this module uses bitwise operators.
 *
 * @module     filter_shelllab/engine/vfs-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {aclAllows, inheritAcl} from './acl-lazy';
import {Quotas, fileKb} from './quota-lazy';

/** Text of the system errors, as printed by the real tools (strerror in the C locale). */
export const ERRORS = {
    ENOENT: 'No such file or directory',
    ENOTDIR: 'Not a directory',
    EISDIR: 'Is a directory',
    EACCES: 'Permission denied',
    EPERM: 'Operation not permitted',
    EEXIST: 'File exists',
    ENOTEMPTY: 'Directory not empty',
    ELOOP: 'Too many levels of symbolic links',
    EDQUOT: 'Disk quota exceeded',
    EINVAL: 'Invalid argument',
    EBUSY: 'Device or resource busy',
};

/** An error of a file system call. */
export class FsError extends Error {
    /**
     * @param {string} code key of ERRORS
     * @param {string} path the path the call was given
     */
    constructor(code, path) {
        super(ERRORS[code] || code);
        this.code = code;
        this.path = path;
    }
}

/**
 * The error of a write refused by a user or group quota (not by the limits of the sandbox).
 *
 * @param {string} path
 * @returns {FsError}
 */
const quotaError = (path) => Object.assign(new FsError('EDQUOT', path), {userQuota: true});

/**
 * Is any of the bits of mask set in mode?
 *
 * @param {number} mode
 * @param {number} mask
 * @returns {boolean}
 */
export const hasBits = (mode, mask) => (mode & mask) !== 0;

/**
 * Permission bits of a new file or directory after the umask.
 *
 * @param {number} mode
 * @param {number} umask
 * @returns {number}
 */
export const applyUmask = (mode, umask) => mode & ~umask;

export const DEFAULT_LIMITS = {files: 2000, bytes: 1048576, fileBytes: 262144};
const MAX_LINKS = 40;

/**
 * Byte length of a string in UTF-8.
 *
 * @param {string} text
 * @returns {number}
 */
export const byteLength = (text) => {
    let n = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c < 0x80) {
            n += 1;
        } else if (c < 0x800) {
            n += 2;
        } else if (c >= 0xd800 && c <= 0xdbff) {
            n += 4;
            i++;
        } else if (c >= 0xdc80 && c <= 0xdcff) {
            n += 1;
        } else {
            n += 3;
        }
    }
    return n;
};

/**
 * Lexically normalised absolute path ("." and ".." removed, no trailing slash).
 *
 * @param {string} path absolute or relative
 * @param {string} cwd absolute working directory
 * @returns {string}
 */
export const normalizePath = (path, cwd = '/') => {
    const full = path.startsWith('/') ? path : `${cwd}/${path}`;
    const parts = [];
    for (const part of full.split('/')) {
        if (part === '' || part === '.') {
            continue;
        }
        if (part === '..') {
            parts.pop();
        } else {
            parts.push(part);
        }
    }
    return '/' + parts.join('/');
};

/** The file system. */
export class Vfs {
    /**
     * @param {Object} [options]
     * @param {Object} [options.limits] files, bytes, fileBytes
     * @param {Function} [options.now] current time in seconds
     */
    constructor(options = {}) {
        this.limits = Object.assign({}, DEFAULT_LIMITS, options.limits || {});
        this.now = options.now || (() => 0);
        this.uid = 0;
        this.gid = 0;
        this.umask = 0o022;
        this.nextIno = 1;
        this.count = 0;
        this.bytes = 0;
        this.quotas = new Quotas(this, byteLength);
        this.root = this.makeNode('dir', 0o755, null);
        this.root.parent = this.root;
    }

    /**
     * A new inode.
     *
     * @param {string} type dir, file or link
     * @param {number} mode permission bits
     * @param {Object|null} parent directory
     * @returns {Object}
     */
    makeNode(type, mode, parent) {
        if (this.count >= this.limits.files) {
            throw new FsError('EDQUOT', '');
        }
        if (this.quotas && parent && this.quotas.charge(this.uid, this.gid, {kb: type === 'dir' ? 4 : 0, inodes: 1}) !== null) {
            throw quotaError('');
        }
        this.count++;
        const node = {type, mode, uid: this.uid, gid: this.gid, mtime: this.now(), ino: this.nextIno++, parent, nlink: 1};
        if (type === 'dir') {
            node.children = new Map();
        } else if (type === 'file') {
            node.content = '';
        } else {
            node.target = '';
        }
        return node;
    }

    /**
     * May the current user do this (r = 4, w = 2, x = 1) to the node?
     *
     * @param {Object} node
     * @param {number} bit
     * @returns {boolean}
     */
    can(node, bit) {
        if (this.uid === 0) {
            return bit !== 1 || node.type === 'dir' || (node.mode & 0o111) !== 0;
        }
        let shift = 0;
        if (node.uid === this.uid) {
            shift = 6;
        } else if (node.acl) {
            return aclAllows(node, this.uid, [this.gid, ...(this.groups || [])], bit);
        } else if (node.gid === this.gid || (this.groups && this.groups.includes(node.gid))) {
            shift = 3;
        }
        return ((node.mode >> shift) & bit) !== 0;
    }

    /**
     * Find a node.
     *
     * @param {string} path as typed
     * @param {string} cwd absolute working directory
     * @param {boolean} [follow=true] follow a symbolic link in the last component
     * @param {number} [links=0] symbolic links followed so far
     * @returns {{node: Object|null, parent: Object, name: string}} node null when only the last component is missing
     */
    lookup(path, cwd, follow = true, links = 0) {
        if (path === '') {
            throw new FsError('ENOENT', path);
        }
        let dir = path.startsWith('/') ? this.root : this.lookup(cwd, '/', true, links).node;
        const parts = path.split('/').filter((p) => p !== '');
        if (parts.length === 0) {
            return {node: dir, parent: dir.parent, name: '/'};
        }
        const trailingSlash = path.endsWith('/');
        for (let i = 0; i < parts.length; i++) {
            const name = parts[i];
            const last = i === parts.length - 1;
            const node = this.child(dir, name, path);
            if (!node) {
                if (last) {
                    return {node: null, parent: dir, name};
                }
                throw new FsError('ENOENT', path);
            }
            if (node.type === 'link' && (!last || follow || trailingSlash)) {
                const rest = parts.slice(i + 1).join('/');
                return this.followLink(node, dir, rest, {path, follow, links, trailingSlash});
            }
            if (last) {
                if (trailingSlash && node.type !== 'dir') {
                    throw new FsError('ENOTDIR', path);
                }
                return {node, parent: name === '.' || name === '..' ? node.parent : dir, name};
            }
            dir = node;
        }
        throw new FsError('ENOENT', path);
    }

    /**
     * One step of a lookup: the entry of a searchable directory.
     *
     * @param {Object} dir
     * @param {string} name
     * @param {string} path for errors
     * @returns {Object|null}
     */
    child(dir, name, path) {
        if (dir.type !== 'dir') {
            throw new FsError('ENOTDIR', path);
        }
        if (!this.can(dir, 1)) {
            throw new FsError('EACCES', path);
        }
        if (name === '.') {
            return dir;
        }
        if (name === '..') {
            return dir.parent;
        }
        return dir.children.get(name) || null;
    }

    /**
     * Continue a lookup at the target of a symbolic link.
     *
     * @param {Object} link the link node
     * @param {Object} dir directory that holds the link
     * @param {string} rest components after the link
     * @param {Object} o path, follow, links, trailingSlash of the lookup
     * @returns {Object}
     */
    followLink(link, dir, rest, o) {
        if (o.links + 1 > MAX_LINKS) {
            throw new FsError('ELOOP', o.path);
        }
        const target = link.target + (rest ? '/' + rest : '') + (o.trailingSlash && !rest ? '/' : '');
        try {
            return this.lookup(target, this.pathOf(dir), o.follow, o.links + 1);
        } catch (e) {
            if (e instanceof FsError) {
                throw new FsError(e.code, o.path);
            }
            throw e;
        }
    }

    /**
     * Absolute path of a node.
     *
     * @param {Object} node
     * @returns {string}
     */
    pathOf(node) {
        const parts = [];
        let n = node;
        while (n !== this.root) {
            const parent = n.parent;
            let name = null;
            for (const [k, v] of parent.children) {
                if (v === n) {
                    name = k;
                    break;
                }
            }
            if (name === null) {
                break;
            }
            parts.unshift(name);
            n = parent;
        }
        return '/' + parts.join('/');
    }

    /**
     * The existing node of a path.
     *
     * @param {string} path
     * @param {string} cwd
     * @param {boolean} [follow=true]
     * @returns {Object}
     */
    get(path, cwd, follow = true) {
        const r = this.lookup(path, cwd, follow);
        if (!r.node) {
            throw new FsError('ENOENT', path);
        }
        return r.node;
    }

    /**
     * Does the path exist?
     *
     * @param {string} path
     * @param {string} cwd
     * @param {boolean} [follow=true]
     * @returns {boolean}
     */
    exists(path, cwd, follow = true) {
        try {
            return this.lookup(path, cwd, follow).node !== null;
        } catch (e) {
            return false;
        }
    }

    /**
     * Content of a file.
     *
     * @param {string} path
     * @param {string} cwd
     * @returns {string}
     */
    readFile(path, cwd) {
        const node = this.get(path, cwd);
        if (node.type === 'dir') {
            throw new FsError('EISDIR', path);
        }
        if (!this.can(node, 4)) {
            throw new FsError('EACCES', path);
        }
        return node.content;
    }

    /**
     * Write (or append to) a file, creating it when missing.
     *
     * @param {string} path
     * @param {string} cwd
     * @param {string} content
     * @param {boolean} [append=false]
     * @returns {Object} the file node
     */
    writeFile(path, cwd, content, append = false) {
        const r = this.lookup(path, cwd, true);
        let node = r.node;
        if (!node) {
            if (path.endsWith('/')) {
                throw new FsError('EISDIR', path);
            }
            if (!this.can(r.parent, 2)) {
                throw new FsError('EACCES', path);
            }
            node = this.makeNode('file', 0o666 & ~this.umask, r.parent);
            inheritAcl(node, r.parent, 0o666);
            r.parent.children.set(r.name, node);
            r.parent.mtime = this.now();
        } else if (node.type === 'dir') {
            throw new FsError('EISDIR', path);
        } else if (!this.can(node, 2)) {
            throw new FsError('EACCES', path);
        }
        this.setContent(node, append ? node.content + content : content, path);
        return node;
    }

    /**
     * Replace the content of a file node, enforcing the quotas.
     *
     * @param {Object} node
     * @param {string} content
     * @param {string} path for errors
     */
    setContent(node, content, path) {
        if (node.device) {
            return;
        }
        const before = node.system ? 0 : byteLength(node.content);
        node.system = false;
        const after = byteLength(content);
        if (after > this.limits.fileBytes || this.bytes - before + after > this.limits.bytes) {
            throw new FsError('EDQUOT', path);
        }
        const used = fileKb(byteLength(node.content));
        const room = this.quotas.charge(node.uid, node.gid, {kb: fileKb(after) - used, inodes: 0});
        if (room !== null) {
            this.fill(node, content, (used + room - (used + room) % 4) * 1024);
            throw quotaError(path);
        }
        this.bytes += after - before;
        node.content = content;
        node.mtime = this.now();
    }

    /**
     * A write that goes over a quota stores what still fits when it only extends the file.
     *
     * @param {Object} node
     * @param {string} content the whole new content
     * @param {number} size bytes the file may have
     */
    fill(node, content, size) {
        if (node.system || !content.startsWith(node.content) || size <= byteLength(node.content)) {
            return;
        }
        let n = Math.min(content.length, size);
        while (byteLength(content.slice(0, n)) > size) {
            n--;
        }
        this.bytes += byteLength(content.slice(0, n)) - byteLength(node.content);
        node.content = content.slice(0, n);
        node.mtime = this.now();
    }

    /**
     * Content of a system file (/etc/passwd): not counted in the quotas until the user changes it.
     *
     * @param {Object} node
     * @param {string} content
     */
    setSystemContent(node, content) {
        if (!node.system) {
            this.bytes -= byteLength(node.content);
        }
        node.content = content;
        node.system = true;
        node.mtime = this.now();
    }

    /**
     * Create a directory.
     *
     * @param {string} path
     * @param {string} cwd
     * @param {number} [mode] permission bits before the umask
     * @returns {Object}
     */
    mkdir(path, cwd, mode = 0o777) {
        const r = this.lookup(path, cwd, false);
        if (r.node) {
            throw new FsError('EEXIST', path);
        }
        if (!this.can(r.parent, 2)) {
            throw new FsError('EACCES', path);
        }
        const node = this.makeNode('dir', mode & ~this.umask, r.parent);
        inheritAcl(node, r.parent, mode);
        r.parent.children.set(r.name, node);
        r.parent.mtime = this.now();
        return node;
    }

    /**
     * Create a symbolic link.
     *
     * @param {string} target text of the link
     * @param {string} path of the new link
     * @param {string} cwd
     * @returns {Object}
     */
    symlink(target, path, cwd) {
        const r = this.lookup(path, cwd, false);
        if (r.node) {
            throw new FsError('EEXIST', path);
        }
        if (!this.can(r.parent, 2)) {
            throw new FsError('EACCES', path);
        }
        const node = this.makeNode('link', 0o777, r.parent);
        node.target = target;
        r.parent.children.set(r.name, node);
        r.parent.mtime = this.now();
        return node;
    }

    /**
     * Remove a file or link (not a directory).
     *
     * @param {string} path
     * @param {string} cwd
     */
    unlink(path, cwd) {
        const r = this.lookup(path, cwd, false);
        if (!r.node) {
            throw new FsError('ENOENT', path);
        }
        if (r.node.type === 'dir') {
            throw new FsError('EISDIR', path);
        }
        if (!this.can(r.parent, 2) || !this.can(r.parent, 1)) {
            throw new FsError('EACCES', path);
        }
        this.detach(r.parent, r.name);
    }

    /**
     * Remove an empty directory.
     *
     * @param {string} path
     * @param {string} cwd
     */
    rmdir(path, cwd) {
        const r = this.lookup(path, cwd, false);
        if (!r.node) {
            throw new FsError('ENOENT', path);
        }
        if (r.node.type !== 'dir') {
            throw new FsError('ENOTDIR', path);
        }
        if (r.node === this.root || r.node.mounted) {
            throw new FsError('EBUSY', path);
        }
        if (r.node.children.size > 0) {
            throw new FsError('ENOTEMPTY', path);
        }
        if (!this.can(r.parent, 2)) {
            throw new FsError('EACCES', path);
        }
        this.detach(r.parent, r.name);
    }

    /**
     * Take a node out of its directory and release its quota.
     *
     * @param {Object} parent
     * @param {string} name
     */
    detach(parent, name) {
        const node = parent.children.get(name);
        parent.children.delete(name);
        parent.mtime = this.now();
        if (node.type === 'file' && node.nlink > 1) {
            // Another hard link still holds the inode.
            node.nlink--;
            if (node.parent === parent) {
                node.parent = this.linkParent(node) || parent;
            }
            return;
        }
        const release = (n) => {
            this.count--;
            if (n.type === 'file' && !n.system) {
                this.bytes -= byteLength(n.content);
            } else if (n.type === 'dir') {
                n.children.forEach(release);
            }
        };
        release(node);
    }

    /**
     * A directory that still holds a hard-linked file (after one of its names was removed).
     *
     * @param {Object} node
     * @returns {Object|null}
     */
    linkParent(node) {
        const walk = (dir) => {
            for (const child of dir.children.values()) {
                if (child === node) {
                    return dir;
                }
                if (child.type === 'dir' && child !== dir) {
                    const found = walk(child);
                    if (found) {
                        return found;
                    }
                }
            }
            return null;
        };
        return walk(this.root);
    }

    /**
     * Create a hard link to an existing file.
     *
     * @param {string} existing
     * @param {string} path of the new name
     * @param {string} cwd
     * @returns {Object} the file node
     */
    link(existing, path, cwd) {
        const node = this.get(existing, cwd, false);
        if (node.type === 'dir') {
            throw new FsError('EPERM', existing);
        }
        const r = this.lookup(path, cwd, false);
        if (r.node) {
            throw new FsError('EEXIST', path);
        }
        if (!this.can(r.parent, 2)) {
            throw new FsError('EACCES', path);
        }
        r.parent.children.set(r.name, node);
        r.parent.mtime = this.now();
        node.nlink++;
        return node;
    }

    /**
     * Rename (move) a node, replacing a file or an empty directory at the new path as rename(2) does.
     *
     * @param {string} from
     * @param {string} to
     * @param {string} cwd
     */
    rename(from, to, cwd) {
        const a = this.lookup(from, cwd, false);
        if (!a.node) {
            throw new FsError('ENOENT', from);
        }
        const b = this.lookup(to, cwd, false);
        if (a.node === b.node) {
            return;
        }
        if (a.node.mounted || (b.node && b.node.mounted)) {
            throw new FsError('EBUSY', from);
        }
        if (!this.can(a.parent, 2) || !this.can(b.parent, 2)) {
            throw new FsError('EACCES', from);
        }
        if (a.node.type === 'dir') {
            for (let d = b.parent; ; d = d.parent) {
                if (d === a.node) {
                    throw new FsError('EINVAL', to);
                }
                if (d === this.root) {
                    break;
                }
            }
        }
        if (b.node) {
            if (b.node.type === 'dir') {
                if (a.node.type !== 'dir') {
                    throw new FsError('EISDIR', to);
                }
                if (b.node.children.size) {
                    throw new FsError('ENOTEMPTY', to);
                }
            } else if (a.node.type === 'dir') {
                throw new FsError('ENOTDIR', to);
            }
            this.detach(b.parent, b.name);
        }
        a.parent.children.delete(a.name);
        a.parent.mtime = this.now();
        b.parent.children.set(b.name, a.node);
        b.parent.mtime = this.now();
        if (a.node.type === 'dir' || a.node.parent === a.parent) {
            a.node.parent = b.parent;
        }
    }

    /**
     * Entries of a directory, sorted bytewise (LC_ALL=C.UTF-8).
     *
     * @param {Object} dir
     * @returns {Array<[string, Object]>}
     */
    entries(dir) {
        return [...dir.children.entries()].sort((a, b) => compareBytes(a[0], b[0]));
    }

    /**
     * Every node under a directory, as a flat list of [relative path, node], sorted.
     *
     * @param {Object} dir
     * @param {string} [prefix]
     * @returns {Array<[string, Object]>}
     */
    list(dir, prefix = '') {
        const out = [];
        for (const [name, node] of this.entries(dir)) {
            const path = prefix + name;
            out.push([path, node]);
            if (node.type === 'dir') {
                out.push(...this.list(node, path + '/'));
            }
        }
        return out;
    }
}

/**
 * Compare strings by their UTF-8 bytes (code point order), like sort and ls in the C.UTF-8 locale.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export const compareBytes = (a, b) => {
    const x = [...a];
    const y = [...b];
    const n = Math.min(x.length, y.length);
    for (let i = 0; i < n; i++) {
        const d = x[i].codePointAt(0) - y[i].codePointAt(0);
        if (d !== 0) {
            return d;
        }
    }
    return x.length - y.length;
};
