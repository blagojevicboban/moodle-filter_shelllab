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
 * Tab completion of the terminal: command names, file names and git subcommands, like bash with its defaults.
 *
 * @module     filter_shelllab/ui/complete-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable max-depth, no-bitwise, no-nested-ternary */

import {compareBytes} from '../engine/vfs-lazy';
import {RESERVED} from '../engine/parser-lazy';

const GIT_COMMANDS = ['add', 'branch', 'check-ignore', 'checkout', 'cherry-pick', 'clean', 'commit', 'config', 'describe',
    'diff', 'init', 'log', 'ls-files', 'merge', 'mv', 'rebase', 'reset', 'restore', 'revert', 'rm', 'show', 'stash',
    'status', 'switch', 'tag'];

/**
 * Escape characters that the shell would split or expand.
 *
 * @param {string} name
 * @returns {string}
 */
const escapeName = (name) => {
    // A leading ~ of the home directory stays unquoted, or the shell would not expand it.
    const home = /^~(\/|$)/.test(name) ? '~' : '';
    return home + name.slice(home.length).replace(/([\s\\'"`$&|;<>()*?[\]#~!{}])/g, '\\$1');
};

/**
 * Longest common prefix.
 *
 * @param {string[]} list
 * @returns {string}
 */
const commonPrefix = (list) => {
    if (!list.length) {
        return '';
    }
    let p = list[0];
    for (const s of list) {
        while (!s.startsWith(p)) {
            p = p.slice(0, -1);
        }
    }
    return p;
};

/**
 * Find the word under the cursor and whether it is in command position.
 *
 * @param {string} before text before the cursor
 * @returns {{start: number, word: string, command: boolean, words: string[]}}
 */
const currentWord = (before) => {
    let start = 0;
    let quote = null;
    let segmentStart = 0;
    for (let i = 0; i < before.length; i++) {
        const c = before[i];
        if (quote) {
            if (c === quote) {
                quote = null;
            }
            continue;
        }
        if (c === '\\') {
            i++;
            continue;
        }
        if (c === '"' || c === "'") {
            quote = c;
            continue;
        }
        if (/\s/.test(c)) {
            start = i + 1;
        } else if ('|;&('.includes(c)) {
            start = i + 1;
            segmentStart = i + 1;
        }
    }
    const segment = before.slice(segmentStart, start).trim();
    const words = segment === '' ? [] : segment.split(/\s+/);
    const command = words.length === 0 || (words.length === 1 && ['sudo', 'time', 'then', 'do', 'else', '!'].includes(words[0]));
    return {start, word: before.slice(start), command, words};
};

/**
 * Unescape a typed word (backslashes and simple quotes) to the name it means.
 *
 * @param {string} word
 * @returns {string}
 */
const unescapeWord = (word) => word.replace(/\\(.)/g, '$1').replace(/["']/g, '');

/**
 * File names that complete a partial path.
 *
 * @param {Object} sh
 * @param {string} partial unescaped
 * @param {boolean} onlyExec only directories and executable files (command position)
 * @returns {Array<{insert: string, show: string, dir: boolean}>}
 */
const fileCandidates = (sh, partial, onlyExec) => {
    const slash = partial.lastIndexOf('/');
    const dirPart = slash >= 0 ? partial.slice(0, slash + 1) : '';
    const base = slash >= 0 ? partial.slice(slash + 1) : partial;
    let dirPath = dirPart === '' ? '.' : dirPart;
    if (dirPath.startsWith('~')) {
        dirPath = sh.env.HOME + dirPath.slice(1);
    }
    let dir;
    try {
        dir = sh.vfs.get(dirPath, sh.cwd);
    } catch (e) {
        return [];
    }
    if (dir.type !== 'dir' || !sh.vfs.can(dir, 4)) {
        return [];
    }
    const out = [];
    for (const [name, node] of sh.vfs.entries(dir)) {
        if (!name.startsWith(base) || (name.startsWith('.') && !base.startsWith('.'))) {
            continue;
        }
        let target = node;
        if (node.type === 'link') {
            try {
                target = sh.vfs.get(`${dirPath.replace(/\/$/, '')}/${name}`, sh.cwd);
            } catch (e) {
                target = node;
            }
        }
        const isDir = target.type === 'dir';
        if (onlyExec && !isDir && !(target.type === 'file' && (target.mode & 0o111))) {
            continue;
        }
        out.push({insert: dirPart + name, show: name + (isDir ? '/' : ''), dir: isDir});
    }
    return out;
};

/**
 * Complete the word before the cursor.
 *
 * @param {Object} sh the shell
 * @param {string} line
 * @param {number} cursor
 * @returns {{start: number, end: number, text: string, candidates: string[]}} text replaces line[start:end];
 *     candidates (more than one) are shown when the text did not grow
 */
export const complete = (sh, line, cursor) => {
    const before = line.slice(0, cursor);
    const {start, word, command, words} = currentWord(before);
    const partial = unescapeWord(word);
    let items = [];
    if (word.startsWith('$')) {
        const name = word.slice(1).replace(/^\{/, '');
        items = Object.keys(sh.env).filter((k) => k.startsWith(name)).sort(compareBytes)
            .map((k) => ({insert: `$${word.startsWith('${') ? '{' : ''}${k}${word.startsWith('${') ? '}' : ''}`, show: k}));
        items.forEach((i) => {
            i.raw = true;
        });
    } else if (command && !partial.includes('/')) {
        const names = new Set([...Object.keys(sh.builtinTable), ...Object.keys(sh.commands), ...Object.keys(sh.functions),
            ...Object.keys(sh.aliases), ...RESERVED]);
        for (const dir of (sh.env.PATH || '').split(':')) {
            try {
                const node = sh.vfs.get(dir, '/');
                for (const [name, child] of node.children || []) {
                    if (child.type === 'file' && (child.mode & 0o111)) {
                        names.add(name);
                    }
                }
            } catch (e) {
                // A missing PATH directory.
            }
        }
        items = [...names].filter((n) => n.startsWith(partial)).sort(compareBytes).map((n) => ({insert: n, show: n}));
    } else if (words[0] === 'git' && words.length === 1) {
        items = GIT_COMMANDS.filter((n) => n.startsWith(partial)).map((n) => ({insert: n, show: n}));
    } else {
        items = fileCandidates(sh, partial, command);
    }
    if (!items.length) {
        return {start, end: cursor, text: word, candidates: []};
    }
    const esc = (i) => (i.raw ? i.insert : escapeName(i.insert));
    if (items.length === 1) {
        const only = items[0];
        return {start, end: cursor, text: esc(only) + (only.dir ? '/' : ' '), candidates: []};
    }
    const prefix = commonPrefix(items.map((i) => i.insert));
    const grown = prefix.length > partial.length;
    return {
        start,
        end: cursor,
        text: grown ? (items[0].raw ? prefix : escapeName(prefix)) : word,
        candidates: grown ? [] : items.map((i) => i.show),
    };
};
