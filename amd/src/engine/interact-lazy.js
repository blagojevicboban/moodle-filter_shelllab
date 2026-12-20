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
 * Programs that ask questions while they run (fdisk, apt).
 *
 * @module     filter_shelllab/engine/interact-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * Run an interactive program: with the terminal as input it becomes the session of the shell, which receives the next
 * lines; with other input the program reads its answers from it.
 *
 * @param {Object} ctx
 * @param {Function} program (out) => generator that yields prompts and returns the exit status
 * @param {string} [eof] written when the input ends before the program does; the status is then 1
 * @returns {number}
 */
export const interact = (ctx, program, eof = '') => {
    let write = ctx.out;
    const out = (text) => write(text);
    const gen = program(out);
    let step = gen.next();
    if (ctx.reader.terminal) {
        if (step.done) {
            return step.value;
        }
        const session = {
            prompt: step.value,
            input(line, sink) {
                write = sink;
                const next = gen.next(line);
                if (next.done) {
                    return {done: true, code: next.value};
                }
                session.prompt = next.value;
                return {done: false, code: 0};
            },
        };
        ctx.shell.session = session;
        return 0;
    }
    while (!step.done) {
        ctx.out(step.value);
        const line = ctx.reader.line();
        if (line === null) {
            ctx.out(`\n${eof}`);
            return eof ? 1 : 0;
        }
        step = gen.next(line.replace(/\n$/, ''));
    }
    return step.value;
};
