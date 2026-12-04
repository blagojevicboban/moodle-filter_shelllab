// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

/**
 * Differential cases of quota, setquota and repquota (quota-tools 4.06 on a throwaway ext4 image with the quota
 * feature, one per case). The recorder writes the device as /dev/sda1 and the WSL user as student. repquota drops
 * the line of root, who owns more in the engine. Every line of a case that shows a grace period also creates the excess,
 * because the clock of the engine moves 60 seconds per line.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const REP = 'sudo repquota -a | grep -v ^root';

export const QUOTA_CASES = [
    {name: 'quota-none', lines: ['quota; echo $?', 'quota -v', 'sudo quota -u nobody', 'quota -u nobody; echo $?',
        'sudo quota -u root', 'quota -u nosuch; echo $?', REP, 'repquota -a; echo $?']},
    {name: 'quota-set', lines: ['sudo setquota -u nobody 100 200 5 8 -a; echo $?', 'sudo quota -u nobody',
        'sudo quota -v -u nobody', 'sudo setquota -u student 10M 1G 1k 2k -a', 'quota', 'quota -s',
        'sudo setquota -u student 0 0 0 0 -a; quota; quota -v', REP,
        'sudo setquota -u -p student nobody -a; sudo quota -v -u nobody']},
    {name: 'quota-inodes', lines: ['sudo setquota -u student 0 0 2 4 -a',
        'mkdir d; echo x > d/a; echo y > d/b; echo $?; echo z > d/c; echo $?; quota; echo $?; quota -q; ' + REP,
        'touch d/e; mkdir d/f; echo $?', 'rm d/a d/b; quota; echo $?', 'ls d']},
    {name: 'quota-blocks', lines: ['sudo setquota -u student 12 24 0 0 -a',
        'seq 1 2000 > a; echo $?; quota; ' + REP + '; seq 1 5000 > b; echo $?; wc -c a b; quota; echo $?; quota -q',
        'cp a c; echo $?; wc -c c', 'echo more >> b; echo $?', 'rm a b c; quota']},
    {name: 'quota-grace', lines: ['sudo setquota -t 90000 3600 -a', 'sudo setquota -u student 4 100 1 50 -a',
        'echo x > a; quota; ' + REP, 'sudo setquota -t 1 1 -a; rm a; echo x > a; sleep 2; echo y > b; echo $?; quota; ' + REP,
        'repquota -a']},
    {name: 'quota-group', lines: ['sudo setquota -g nogroup 5 6 7 8 -a', 'sudo quota -g nogroup',
        'sudo touch f; sudo chgrp nogroup f; sudo quota -g nogroup', 'sudo repquota -g -a | grep -v ^root',
        'quota -g nogroup; echo $?', 'sudo repquota -s -g -a | grep -v ^root']},
    {name: 'quota-errors', lines: ['setquota -u nobody 1 2 3 4 -a; echo $?', 'sudo setquota -u nosuch 1 2 3 4 -a; echo $?',
        'sudo setquota -u nobody 1 2 3 4 /nonexist; echo $?', 'sudo setquota -u nobody 1 2 3 -a; echo $?',
        'sudo setquota -u nobody abc 0 0 0 -a 2>&1 | head -1', 'sudo setquota -u nobody 0 0 5x 0 -a 2>&1 | head -1',
        'sudo setquota 2>&1 | head -1', 'sudo setquota -u -g nobody 1 2 3 4 -a 2>&1 | head -1',
        'sudo setquota -u nobody 1 2 3 4 2>&1 | head -1', 'setquota -t 5 5 -a; echo $?',
        'repquota 2>&1 | head -1']},
];
