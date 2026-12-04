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
 * Differential cases of getfacl and setfacl (acl 2.3.2 on ext4). The named entries use nobody and nogroup, which
 * exist in both systems; the recorder writes the name of the WSL user as student. ls -l skips the total line: ext4
 * may put a large ACL in a block of its own. Access checks as another user need root, so they have unit tests only.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

export const ACL_CASES = [
    {name: 'acl-basic', lines: ['touch a b', 'setfacl -m u:nobody:rw a; echo $?', 'getfacl a', 'ls -l | cut -c1-12',
        'setfacl -m g:nogroup:r,g::rw a', 'getfacl a', 'stat -c %A a', 'setfacl -m user:nobody:r-x,other::- a',
        'getfacl --omit-header a', 'setfacl -m u::7,o:5 b; getfacl -c b; ls -l b | cut -c1-11']},
    {name: 'acl-mask', lines: ['touch a', 'setfacl -m u:nobody:rwx a', 'chmod 640 a; getfacl -c a', 'chmod g+w a; getfacl -c a',
        'setfacl -m m::r a; getfacl -c a', 'getfacl -ce a', 'getfacl -cE a', 'setfacl -n -m u:nobody:rw a; getfacl -c a',
        'setfacl -m m::-,u:nobody:r a; getfacl -c a', 'setfacl --mask -m m::- a; getfacl -c a',
        'touch m; setfacl -m m::r m; getfacl -c m; ls -l m | cut -c1-11']},
    {name: 'acl-remove', lines: ['touch a', 'setfacl -m u:nobody:rw,g:nogroup:rwx a', 'setfacl -x g:nogroup a; getfacl -c a',
        'setfacl -x u:nobody,u:nobody a; getfacl -c a', 'setfacl -m u:nobody:rw a; chmod g-w a', 'setfacl -b a; getfacl -c a',
        'ls -l a | cut -c1-11', 'setfacl --set u::rw,g::r,o::-,u:nobody:rw a; getfacl -c a', 'setfacl --set=u::rwx,g::-,o::- a',
        'getfacl -c a', 'setfacl --remove-all a; getfacl -c a']},
    {name: 'acl-default', lines: ['mkdir d', 'setfacl -d -m u:nobody:rwx,g:nogroup:rx d; echo $?', 'getfacl d',
        'touch d/f; mkdir d/s; echo hi > d/g', 'getfacl d/f d/s', 'getfacl -c d/g', 'ls -l d | tail -n +2 | cut -c1-11', 'ls -ld d | cut -c1-11',
        'getfacl -a d', 'getfacl -d d', 'getfacl --default --omit-header d/s', 'setfacl -m d:o::- d; getfacl -cd d',
        'touch d/h; getfacl -c d/h']},
    {name: 'acl-default-copy', lines: ['mkdir d; setfacl -d -m g:nogroup:rwx d', 'touch a b; setfacl -m u:nobody:r a; chmod 600 b',
        'cp a d/a1; cp -p a d/a2; cp b d/b1', 'getfacl -c d/a1 d/a2 d/b1', 'mkdir -m 700 d/m; getfacl -c d/m',
        'mkdir x; cp -r x d/x; getfacl -c d/x', 'cp -a d e; getfacl -c e e/a2', 'mv a d/a3; getfacl -c d/a3']},
    {name: 'acl-default-k', lines: ['mkdir d', 'setfacl -m d:u:nobody:r d', 'getfacl -c d', 'setfacl -k d; getfacl -c d',
        'ls -ld d | cut -c1-11', 'setfacl -d -m u::rwx d; getfacl -c d', 'ls -ld d | cut -c1-11', 'touch d/f; getfacl -c d/f',
        'setfacl -d --set u::rw,g::r,o::-,m::r,u:nobody:rw d; getfacl -c d', 'setfacl -b d; getfacl -c d']},
    {name: 'acl-errors', lines: ['touch a; mkdir d', 'setfacl -m u:bogus:rw a; echo $?', 'setfacl -m u:nobody:rwq a; echo $?',
        'setfacl -m x:: a; echo $?', 'setfacl -m u:nobody a; echo $?', 'setfacl -m u:nobody:rw nope; echo $?',
        'setfacl a; echo $?', 'setfacl -m; echo $?', 'getfacl; echo $?', 'getfacl nope a; echo $?',
        'setfacl -m u:nobody:r a; setfacl -x m:: a; echo $?', 'setfacl -d -m u:nobody:r a; echo $?', 'setfacl -x u:: a; echo $?',
        'setfacl --set u:nobody:rw a; echo $?', 'setfacl -m u:nobody:r /etc/passwd; echo $?', 'setfacl -m u:root:rr a; echo $?',
        'setfacl -x u:nobody:rw a; echo $?', 'setfacl -d -m d:u::r d; echo $?', 'setfacl -m g:nobody:r a; echo $?',
        'setfacl -z a; echo $?', 'getfacl -z a; echo $?', 'getfacl --bogus a; echo $?', 'setfacl --bogus a; echo $?',
        'setfacl -M nope a; echo $?', 'getfacl a/x; echo $?', 'setfacl -m u:nobody:r a -x u:nobody; echo $?', 'getfacl -c a']},
    {name: 'acl-options', lines: ['touch a b; mkdir d; setfacl -m u:nobody:rw a; setfacl -d -m o::r d', 'getfacl -s a b d',
        'getfacl -n a', 'getfacl ./b .//b | grep file', 'getfacl "$PWD/b" >/dev/null', 'getfacl -v; setfacl -v',
        'setfacl --test -m u:nobody:rwx a; setfacl --test -m g::r d; setfacl --test -m d:u::r d', 'getfacl -c a',
        'touch e; setfacl -m u:nobody:rwX e; chmod u+x e; setfacl -m g:nogroup:X e; getfacl -c e',
        'setfacl -m u:nobody:5,g:nogroup:07,o:0 e; getfacl -c e', 'setfacl -m "u:nobody: r w ,g::r" e; getfacl -c e',
        'setfacl -m u:65534:rwx,g:65534:r e; getfacl -cn e', 'setfacl -m u:4242:r e; getfacl -c e',
        'setfacl -m u:nobody:r a -x u:nobody b; getfacl -c a b', 'setfacl -m u:nobody:r a b; setfacl -x u:nobody -- a; getfacl -cs a b',
        'getfacl --access --skip-base --numeric a', 'echo b | getfacl -c -', 'chmod 1777 d; getfacl d']},
    {name: 'acl-recursive', lines: ['mkdir -p t/u/v; touch t/u/v/f', 'setfacl -R -m u:nobody:rX t; echo $?', 'getfacl -R t',
        'setfacl -R -d -m g:nogroup:rwx t; getfacl -Rc t | grep -c default', 'ln -s u/v/f t/l; setfacl -R -m u:nobody:rw t',
        'getfacl -Rc t | grep -c nobody:rw-', 'getfacl -c t/l', 'getfacl -cP t/l; echo $?', 'setfacl -R -b t; getfacl -Rsc t']},
    {name: 'acl-files', lines: ['touch a b c; mkdir d', 'setfacl -m u:nobody:rw,g:nogroup:r a', 'getfacl a | setfacl --set-file=- b',
        'getfacl -c b', 'printf "u:nobody:rwx\\n# comment\\n\\ng:nogroup:w  # x\\n" > m.acl; setfacl -M m.acl c; getfacl -c c',
        'echo u:nobody > x.acl; setfacl -X x.acl c; getfacl -c c', 'echo "u:bad:r" > bad.acl; setfacl -M bad.acl c; echo $?',
        'echo "u:nobody:q" | setfacl -M - c; echo $?', 'setfacl -d -m u:nobody:r d; getfacl -R a d | grep -v "^# [og]" > bk',
        'setfacl -b a; setfacl -k d; setfacl --restore=bk; echo $?', 'getfacl -c a d', 'echo "user::rw-" | setfacl --restore=-; echo $?',
        'printf "# file: zz\\nuser::rw-\\ngroup::r--\\nother::r--\\n" > z.bk; setfacl --restore=z.bk; echo $?']},
];
