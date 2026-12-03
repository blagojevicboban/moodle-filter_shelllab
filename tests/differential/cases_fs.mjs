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
 * Differential cases of the file commands of phase 1: rmdir, cp, mv, ln, stat, find, chown, du.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const TREE = 'mkdir -p p/a/b p/c; echo hi > p/a/f.txt; echo hello > p/a/b/g.txt; touch p/c/e.log p/top.txt';

export const FS_CASES = [
    // Rmdir.
    {name: 'rmdir', lines: ['mkdir a b; touch b/f', 'rmdir a; echo $?', 'rmdir b; echo $?', 'rmdir nope b/f; echo $?', 'ls']},
    {name: 'rmdir-p', lines: ['mkdir -p x/y/z', 'rmdir -pv x/y/z; echo $?', 'ls', 'rmdir; echo $?']},

    // Cp.
    {name: 'cp-file', lines: ['echo data > a', 'cp a b; cat b', 'cp -v a c', 'mkdir d; cp a b d; ls d', 'cp a; echo $?',
        'cp nope x; echo $?']},
    {name: 'cp-dir', lines: ['mkdir d; touch d/f', 'cp d e; echo $?', 'cp -r d e; ls e', 'cp -rv d e', 'ls e']},
    {name: 'cp-errors', lines: ['echo a > a; mkdir d', 'cp a a; echo $?', 'cp a b c; echo $?', 'cp d/ x 2>&1; echo $?',
        'cp -r d d/sub; echo $?']},
    {name: 'cp-modes', lines: ['echo x > s; chmod 700 s', 'cp s t; cp -p s u', 'echo y > v; chmod 600 v; cp s v',
        'ls -l s t u v | cut -c1-10']},
    {name: 'cp-flags', lines: ['echo new > a; echo old > b', 'cp -n a b; cat b', 'cp -i a b < /dev/null; cat b', 'cp -f a b; cat b',
        'cp -u b a; echo $?']},

    // Mv.
    {name: 'mv-rename', lines: ['echo a > a', 'mv a b; ls', 'mv -v b c', 'mkdir d; mv c d; ls d', 'mv d e; ls -R']},
    {name: 'mv-errors', lines: ['mkdir d; touch f', 'mv nope x; echo $?', 'mv d d/sub; echo $?', 'mv f; echo $?',
        'mv f g h; echo $?', 'mkdir e; touch e/d; mv d e; echo $?']},
    {name: 'mv-overwrite', lines: ['echo 1 > a; echo 2 > b', 'mv -n a b; cat b', 'mv a b; cat b; ls', 'mkdir x y; touch y/x',
        'mv x y; echo $?']},

    // Ln.
    {name: 'ln-symlink', lines: ['echo t > target', 'ln -s target link; cat link', 'ls -l link | cut -c1-10; readlink link',
        'ln -s target link; echo $?', 'ln -sf nowhere link; cat link; echo $?', 'ln -sv /etc/hostname h']},
    {name: 'ln-hard', lines: ['echo x > a', 'ln a b; echo more >> b; cat a', 'ls -l a | cut -c1-12', 'rm a; cat b',
        'mkdir d; ln d e; echo $?', 'ln nope z; echo $?']},
    {name: 'ln-dir', lines: ['mkdir d; touch f', 'ln -s ../f d/', 'readlink d/f; readlink -f d/f; realpath d/f',
        'ln -s /tmp t; ls -d t/..; readlink nope; echo $?']},

    // Stat (only fixed fields: sizes, modes and names, no dates or inodes).
    {name: 'stat-format', lines: ['echo hello > f; mkdir d; ln -s f l; chmod 640 f',
        'stat -c "%n %s %a %A %F %U %G" f d l', 'stat --format="%n:%h" f', 'stat -L -c %F l', 'stat nope; echo $?']},

    // Find.
    {name: 'find-basic', lines: [TREE, 'find p | sort', 'find p -type f | sort', 'find p -type d | sort',
        'find p -name "*.txt" | sort', 'find . -maxdepth 1 | sort']},
    {name: 'find-tests', lines: [TREE, 'find p -name "*.txt" -o -name "*.log" | sort', 'find p -not -name "*.txt" -type f | sort',
        'find p -empty | sort', 'find p -mindepth 2 -type f | sort',
        'find p -iname "F.TXT" | sort', 'find p -path "*a/b*" | sort']},
    {name: 'find-size', lines: [TREE, 'find p -size +0 -type f | sort', 'find p -size 0 -type f | sort',
        'find p -newer p/a/f.txt | sort']},
    {name: 'find-actions', lines: [TREE, 'find p -name "*.txt" -exec wc -c {} \\; | sort', 'find p -name "*.txt" -exec echo {} + | tr " " "\n" | sort',
        'find p -name "*.log" -delete; find p | sort', 'find p -type f -print | sort']},
    {name: 'find-errors', lines: ['find nope; echo $?', 'find . -foo; echo $?', 'find . -name; echo $?',
        'find . -type q; echo $?']},
    {name: 'find-perm', lines: ['touch a b; chmod 755 a; mkdir d', 'find . -perm 755 | sort', 'find . -perm -u+x -type f | sort',
        'find . -user $(whoami) -type f | sort']},

    // Chown as an ordinary user.
    {name: 'chown-user', lines: ['touch f', 'chown $(whoami) f; echo $?', 'chown root f; echo $?',
        'chown nobody:nogroup f; echo $?', 'chown nouser f; echo $?', 'chown; echo $?']},

    // Du.
    {name: 'du', lines: [TREE, 'du p | sort -k2', 'du -s p', 'du -sh p', 'du -a p/a | sort -k2', 'du -c p/a p/c | sort -k2']},
];
