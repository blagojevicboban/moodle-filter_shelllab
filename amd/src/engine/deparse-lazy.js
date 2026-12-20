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
 * Print a parsed command back as text, in the layout bash uses for type and declare -f.
 *
 * @module     filter_shelllab/engine/deparse-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-nested-ternary */

const TAB = '    ';

/**
 * Text of a redirection.
 *
 * @param {Object} r
 * @returns {string}
 */
const redir = (r) => {
    const fd = r.fd === null ? '' : String(r.fd);
    if (r.op === '>&' || r.op === '<&') {
        return `${fd}${r.op}${r.target.raw}`;
    }
    if (r.op === '<<' || r.op === '<<-') {
        return `${fd}${r.op} ${r.target.raw}`;
    }
    return `${fd}${r.op} ${r.target.raw}`;
};

/**
 * One command on one line (without the trailing separator).
 *
 * @param {Object} cmd
 * @param {string} ind indentation of the line
 * @returns {string}
 */
const command = (cmd, ind) => {
    const redirs = (cmd.redirs || []).map(redir);
    const tail = redirs.length ? ` ${redirs.join(' ')}` : '';
    switch (cmd.type) {
        case 'simple':
            return [...cmd.assigns.map((a) => `${a.name}${a.append ? '+' : ''}=${a.word.raw}`), ...cmd.words.map((w) => w.raw),
                ...redirs].join(' ');
        case 'group':
            return `{ \n${list(cmd.body, ind + TAB, false)}\n${ind}}${tail}`;
        case 'subshell':
            return `( ${list(cmd.body, '', false).trim().replace(/;\n\s*/g, '; ')} )${tail}`;
        case 'if': {
            let s = '';
            cmd.clauses.forEach((c, i) => {
                s += `${i ? `${ind}elif ` : 'if '}${inline(c.cond)}; then\n${list(c.body, ind + TAB, true)}\n`;
            });
            if (cmd.elseBody) {
                s += `${ind}else\n${list(cmd.elseBody, ind + TAB, true)}\n`;
            }
            return `${s}${ind}fi${tail}`;
        }
        case 'while':
            return `${cmd.until ? 'until' : 'while'} ${inline(cmd.cond)}; do\n${list(cmd.body, ind + TAB, true)}\n` +
                `${ind}done${tail}`;
        case 'for':
            return `for ${cmd.name} in ${cmd.words === null ? '"$@"' : cmd.words.map((w) => w.raw).join(' ')};\n${ind}do\n` +
                `${list(cmd.body, ind + TAB, true)}\n${ind}done${tail}`;
        case 'arithfor':
            return `for ((${cmd.init.trim()}; ${cmd.cond.trim()}; ${cmd.step.trim()}))\n${ind}do\n` +
                `${list(cmd.body, ind + TAB, true)}\n${ind}done${tail}`;
        case 'case': {
            let s = `case ${cmd.word.raw} in \n`;
            for (const item of cmd.items) {
                s += `${ind}${TAB}${item.patterns.map((p) => p.raw).join(' | ')})\n`;
                if (item.body.items.length) {
                    s += `${list(item.body, ind + TAB + TAB, false)}\n`;
                }
                s += `${ind}${TAB};;\n`;
            }
            return `${s}${ind}esac${tail}`;
        }
        case 'arith':
            return `(( ${cmd.src.trim()} ))${tail}`;
        case 'cond':
            return `[[ ... ]]${tail}`;
        case 'funcdef':
            return `${cmd.name} () \n${ind}${command(cmd.body, ind)}`;
        default:
            return '';
    }
};

/**
 * A pipeline.
 *
 * @param {Object} p
 * @param {string} ind
 * @returns {string}
 */
const pipeline = (p, ind) => (p.bang ? '! ' : '') + p.commands.map((c) => command(c, ind)).join(' | ');

/**
 * An and-or chain.
 *
 * @param {Object} node
 * @param {string} ind
 * @returns {string}
 */
const andor = (node, ind) => [pipeline(node.first, ind), ...node.rest.map((r) => `${r.op} ${pipeline(r.pipeline, ind)}`)]
    .join(' ');

/**
 * A list on one line (conditions of if and while).
 *
 * @param {Object} l
 * @returns {string}
 */
const inline = (l) => l.items.map((it) => andor(it.node, '')).join('; ');

/**
 * A list, one command per line.
 *
 * @param {Object} l
 * @param {string} ind
 * @param {boolean} lastSemicolon the last command also ends with ;
 * @returns {string}
 */
const list = (l, ind, lastSemicolon) => l.items.map((it, i) => {
    const sep = it.background ? ' &' : (i < l.items.length - 1 || lastSemicolon ? ';' : '');
    return `${ind}${andor(it.node, ind)}${sep}`;
}).join('\n');

/**
 * Text of a function, as type and declare -f print it.
 *
 * @param {string} name
 * @param {Object} body the compound command of the function
 * @returns {string} with a final newline
 */
export const deparseFunction = (name, body) => {
    if (body.type === 'group') {
        return `${name} () \n{ \n${list(body.body, TAB, false)}\n}\n`;
    }
    return `${name} () \n${command(body, '')}\n`;
};
