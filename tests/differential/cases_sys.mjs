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
 * Differential cases of tar (phase 1). The user commands (useradd, passwd, ...) need root and would change the WSL
 * system, so they have unit tests only. The archives are removed at the end: their bytes are not compared.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const TREE = 'mkdir -p p/a; echo one > p/a/f; echo two > p/g; chmod 750 p/a';

export const SYS_CASES = [
    {name: 'tar-create', lines: [TREE, 'tar cf p.tar p; echo $?', 'tar tf p.tar | sort', 'tar cvf q.tar p/g p/a/f', 'rm -r p',
        'tar xf p.tar; cat p/a/f p/g', 'ls -ld p/a | cut -c1-10', 'rm p.tar q.tar']},
    {name: 'tar-gzip', lines: [TREE, 'tar czf p.tgz p', 'tar tzf p.tgz | sort', 'mkdir out; tar xzf p.tgz -C out; cat out/p/g',
        'tar -xvf p.tgz -C out | sort', 'rm p.tgz']},
    {name: 'tar-errors', lines: ['tar cf x.tar nope; echo $?', 'tar xf nope.tar; echo $?', 'tar; echo $?', 'echo hi > f',
        'tar tf f; echo $?', 'rm -f x.tar']},
];
