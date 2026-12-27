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
 * The snapshot a quiz attempt sends to the server: files, Git repositories and the command history.
 *
 * @module     filter_shelllab/snapshot-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {byteLength} from './engine/vfs-lazy';

export const SNAPSHOT_SCHEMA = 'shelllab-snapshot-v1';
/** Largest snapshot in bytes (the PHP verifier has the same limit). */
export const MAX_SNAPSHOT_BYTES = 262144;
const SYSTEM_DIRS = new Set(['bin', 'etc', 'home', 'root', 'tmp', 'usr', 'usr/bin', 'var', 'var/log',
    'var/spool', 'var/spool/cron', 'var/spool/cron/crontabs']);

/**
 * The quota limits of a shell, when there are any.
 *
 * @param {Object} sh the Shell
 * @returns {Object}
 */
const quotaField = (sh) => {
    const quotas = sh.vfs.quotas.list((type, id) => (type === 'user' ? sh.userName(id) : sh.groupName(id)));
    return quotas.length ? {quotas} : {};
};

/**
 * The snapshot of a shell, with binary data as it is.
 *
 * @param {Object} sh the Shell
 * @returns {Object}
 */
const rawSnapshot = (sh) => {
    const files = {};
    for (const [rel, e] of Object.entries(sh.dump('/'))) {
        if (e.type === 'dir' && SYSTEM_DIRS.has(rel) && e.owner === 'root') {
            continue;
        }
        if (rel === 'dev' || rel.startsWith('dev/')) {
            continue;
        }
        const entry = {type: e.type, mode: e.mode.toString(8).padStart(4, '0'), owner: e.owner, group: e.group};
        if (e.type === 'file') {
            entry.content = e.content;
        } else if (e.type === 'link') {
            entry.target = e.target;
        }
        if (typeof e.acl === 'string') {
            entry.acl = e.acl;
        }
        if (typeof e.defaultAcl === 'string') {
            entry.defaultAcl = e.defaultAcl;
        }
        files[`/${rel}`] = entry;
    }
    const repos = [];
    for (const [root, repo] of sh.repos) {
        const marker = repo.bare ? root : `${root === '/' ? '' : root}/.git`;
        if (!sh.vfs.exists(marker, '/', false)) {
            continue;
        }
        const json = repo.toJSON();
        if (!repo.bare) {
            // The .git folder is not in the files; the grader needs the exclude rules for git_clean_working_tree.
            try {
                const node = sh.vfs.lookup(`${marker}/info/exclude`, '/', true).node;
                if (node && node.type === 'file') {
                    json.exclude = node.content;
                }
            } catch (e) {
                // No exclude file.
            }
        }
        repos.push(json);
    }
    return {
        ...quotaField(sh),
        schema: SNAPSHOT_SCHEMA,
        user: sh.login,
        hostname: sh.hostname,
        cwd: sh.cwd,
        status: sh.status,
        startClock: sh.startClock ?? null,
        clock: sh.clock,
        history: sh.history.slice(),
        edits: sh.edits.map((e) => Object.assign({}, e)),
        files,
        repos,
        services: sh.services.list(),
        disks: sh.disks.list(),
        packages: sh.packages.list(),
    };
};

// A byte of binary data that is not UTF-8 is a lone surrogate in the engine; JSON readers (PHP) refuse those.
const readable = (key, value) => (typeof value === 'string'
    ? value.replace(/[\udc80-\udcff]/gu, '�') : value);

/**
 * The snapshot of a shell; bytes of binary files that are not text become U+FFFD.
 *
 * @param {Object} sh the Shell
 * @returns {Object}
 */
export const buildSnapshot = (sh) => JSON.parse(JSON.stringify(rawSnapshot(sh), readable));

/**
 * The snapshot as JSON, or null when it is larger than the limit.
 *
 * @param {Object} snapshot
 * @returns {string|null}
 */
export const serialiseSnapshot = (snapshot) => {
    const json = JSON.stringify(snapshot);
    return byteLength(json) > MAX_SNAPSHOT_BYTES ? null : json;
};
