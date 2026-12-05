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
 * Differential cases of local copies with rsync 3.2.7. The byte counts of the -v summary depend on the protocol, so
 * those two lines are filtered out. "sleep 1" separates the file times in real bash.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const TREE = 'mkdir -p src/sub; echo a > src/a.txt; echo bb > src/sub/b.log; ln -s a.txt src/ln; chmod 600 src/a.txt';
const NOSTATS = ' | grep -v -e "^sent " -e "^total size"';
const CHANGE = 'sleep 1; echo changed >> src/a.txt; echo n > src/new; rm src/sub/b.log';

export const RSYNC_CASES = [
    {name: 'rsync-files', lines: [TREE, 'rsync src/a.txt copy; echo $?; ls -l copy', 'rsync src dst0; echo $?; ls',
        'mkdir many; rsync src/a.txt src/sub/b.log many; ls many', 'rsync -a src/a.txt single; ls -l single',
        'rsync -av src/a.txt other/' + NOSTATS, 'ls -R other']},
    {name: 'rsync-archive', lines: [TREE, 'rsync -av src backup' + NOSTATS, 'ls -lR backup', 'rsync -av src backup' + NOSTATS,
        'rsync -ai src/ mirror', 'rsync -ai src/ mirror; echo $?', 'diff -r src mirror; echo $?']},
    {name: 'rsync-update', lines: [TREE, 'rsync -a src/ mirror', CHANGE, 'rsync -ain --delete src/ mirror; ls -R mirror',
        'rsync -av --delete src/ mirror' + NOSTATS, 'ls -R mirror; cat mirror/a.txt', 'rsync -ai --delete src/ mirror; echo $?']},
    {name: 'rsync-no-times', lines: [TREE, 'sleep 1; rsync -r src/ plain', 'ls -R plain', 'rm src/ln', 'sleep 1; rsync -ri src/ plain']},
    {name: 'rsync-exclude', lines: [TREE, 'rsync -a --exclude="*.txt" --exclude=sub src/ ex; ls ex',
        'rsync -a --exclude "sub/" src/ ex2; ls ex2', 'rsync -a --exclude=/a.txt src/ ex3; ls -R ex3',
        'rsync -ai --exclude="*.log" src ex4']},
    {name: 'rsync-delete-tree', lines: [TREE, 'rsync -a src/ m', 'sleep 1; mkdir -p m/old/deep; touch m/old/x m/old/deep/y m/zz m/aa',
        'sleep 1; rsync -a --delete src/ m -v' + NOSTATS, 'ls -R m']},
    {name: 'rsync-perms', lines: [TREE, 'rsync -a src/ m', 'chmod 644 src/a.txt', 'rsync -ai src/ m; ls -l m/a.txt']},
    {name: 'rsync-keep-newer', lines: [TREE, 'rsync -a src/ m', 'sleep 1; echo newer-copy > m/a.txt', 'rsync -aui src/ m; cat m/a.txt',
        'rsync -ai src/ m; cat m/a.txt']},
    {name: 'rsync-errors', lines: [TREE, 'rsync -a nope x; echo $?', 'rsync -a src/a.txt nodir/deeper/x; echo $?',
        'rsync -a src/ nodir/deeper; echo $?', 'echo f > f; rsync -a src/ f; echo $?']},
];
