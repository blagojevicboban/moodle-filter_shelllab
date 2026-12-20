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
 * The file tree beside the terminal: the home directory (or /) with permissions, refreshed after every command.
 *
 * @module     filter_shelllab/ui/fs_explorer-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {modeString} from '../engine/builtins_fs-lazy';

const MAX_ITEMS = 400;

/** The file tree panel. */
export class FileTree {
    /**
     * @param {HTMLElement} element the panel body
     * @param {Object} options
     * @param {Function} options.t strings
     * @param {Function} [options.onOpen] called with the absolute path of a clicked file
     */
    constructor(element, options) {
        this.element = element;
        this.t = options.t;
        this.onOpen = options.onOpen || null;
        this.open = new Set();
        this.base = null;
        element.addEventListener('toggle', (e) => {
            const d = e.target;
            if (d.tagName === 'DETAILS' && d.dataset.path) {
                if (d.open) {
                    this.open.add(d.dataset.path);
                } else {
                    this.open.delete(d.dataset.path);
                }
            }
        }, true);
        element.addEventListener('click', (e) => {
            const file = e.target.closest('[data-file]');
            if (file && this.onOpen) {
                this.onOpen(file.dataset.file);
            }
        });
    }

    /**
     * Draw the tree again from the shell.
     *
     * @param {Object} sh
     */
    refresh(sh) {
        const vfs = sh.vfs;
        if (this.base === null) {
            this.base = sh.env.HOME;
            this.open.add(this.base);
        }
        // Folders on the way to the working directory are opened once.
        let p = '';
        for (const part of sh.cwd.split('/').filter(Boolean)) {
            p += `/${part}`;
            if (p.startsWith(this.base) && !this.open.has(`seen:${p}`)) {
                this.open.add(p);
                this.open.add(`seen:${p}`);
            }
        }
        let root;
        try {
            root = vfs.get(this.base, '/');
        } catch (e) {
            this.base = '/';
            root = vfs.get('/', '/');
        }
        let count = 0;
        const list = (dir, path) => {
            const ul = document.createElement('ul');
            ul.className = 'shelllab-tree-list';
            ul.setAttribute('role', 'group');
            if (!vfs.can(dir, 4) || !vfs.can(dir, 1)) {
                const li = document.createElement('li');
                li.className = 'shelllab-tree-denied';
                li.textContent = this.t('tree_denied');
                ul.appendChild(li);
                return ul;
            }
            for (const [name, node] of vfs.entries(dir)) {
                if (++count > MAX_ITEMS) {
                    const li = document.createElement('li');
                    li.textContent = this.t('tree_more');
                    ul.appendChild(li);
                    break;
                }
                const full = path === '/' ? `/${name}` : `${path}/${name}`;
                ul.appendChild(item(name, node, full));
            }
            return ul;
        };
        const label = (name, node, full) => {
            const span = document.createElement('span');
            span.className = `shelllab-tree-name shelllab-tree-${node.type}${full === sh.cwd ? ' shelllab-tree-cwd' : ''}`;
            span.textContent = node.type === 'link' ? `${name} -> ${node.target}` : name + (node.type === 'dir' ? '/' : '');
            const mode = document.createElement('span');
            mode.className = 'shelllab-tree-mode';
            mode.textContent = ` ${modeString(node)} ${sh.userName(node.uid)}`;
            const wrap = document.createElement('span');
            wrap.append(span, mode);
            if (full === sh.cwd) {
                wrap.setAttribute('aria-current', 'location');
            }
            return wrap;
        };
        const item = (name, node, full) => {
            const li = document.createElement('li');
            li.setAttribute('role', 'treeitem');
            if (node.type === 'dir') {
                const details = document.createElement('details');
                details.dataset.path = full;
                details.open = this.open.has(full);
                const summary = document.createElement('summary');
                summary.appendChild(label(name, node, full));
                details.appendChild(summary);
                if (details.open) {
                    details.appendChild(list(node, full));
                } else {
                    details.addEventListener('toggle', () => {
                        if (details.open && details.children.length === 1) {
                            details.appendChild(list(node, full));
                        }
                    }, {once: true});
                }
                li.appendChild(details);
            } else {
                const l = label(name, node, full);
                if (node.type === 'file') {
                    l.dataset.file = full;
                    l.classList.add('shelllab-tree-file-open');
                }
                li.appendChild(l);
            }
            return li;
        };
        const top = document.createElement('ul');
        top.className = 'shelllab-tree-list shelllab-tree-root';
        top.setAttribute('role', 'tree');
        top.setAttribute('aria-label', this.t('files'));
        top.appendChild(item(this.base, root, this.base));
        this.element.replaceChildren(top);
    }
}
