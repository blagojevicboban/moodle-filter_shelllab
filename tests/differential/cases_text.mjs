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
 * Differential cases of the text commands of phase 1: head, tail, printf, sort, uniq, cut, tr, sed, awk, diff, tee,
 * seq, nl, rev and the colours of ls and grep.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const NUMS = 'seq 1 12 > n.txt';
const CSV = 'printf "name,age,city\\nana,31,Novi Sad\\nbob,25,Beograd\\ncid,40,Nis\\nana,22,Subotica\\n" > p.csv';
const WORDS = 'printf "pear\\napple\\nPear\\nbanana\\napple\\n10\\n9\\n\\nbanana\\n" > w.txt';
const LOG = 'printf "200 /index.html 12\\n404 /missing 3\\n500 /api/err 7\\n404 /old 5\\n200 /about 9\\n" > a.log';

export const TEXT_CASES = [
    // Head and tail.
    {name: 'head', lines: [NUMS, 'head n.txt', 'head -n 3 n.txt', 'head -3 n.txt', 'head -n -9 n.txt', 'head -c 5 n.txt; echo',
        'seq 3 | head -n 1', 'head n.txt n.txt | head -n 13', 'head nope; echo $?']},
    {name: 'tail', lines: [NUMS, 'tail n.txt', 'tail -n 2 n.txt', 'tail -2 n.txt', 'tail -n +11 n.txt', 'tail -c 4 n.txt',
        'printf "a\\nb" | tail -n 1; echo', 'tail -n 1 n.txt n.txt']},

    // Printf.
    {name: 'printf', lines: ['printf "%s-%s\\n" a b c d', 'printf "%d %5d|%-5d|%05d\\n" 42 7 7 7',
        'printf "%x %o %X %e\\n" 255 8 255 1500',
        'printf "%.2f %8.3f %c %%\\n" 3.14159 2.5 hello', 'printf "%s\\n"', 'printf "%b\\n" "a\\tb"', 'printf "%q\\n" "a b"',
        'printf "%d\\n" abc; echo $?', 'printf "[%10s][%-10s]\\n" hi hi', 'printf -v v "%03d" 5; echo $v']},

    // Sort and uniq.
    {name: 'sort', lines: [WORDS, 'sort w.txt', 'sort -r w.txt', 'sort -n w.txt', 'sort -u w.txt', 'sort -f w.txt',
        'sort w.txt | uniq', 'sort w.txt | uniq -c', 'sort w.txt | uniq -d', 'sort w.txt | uniq -u']},
    {name: 'sort-keys', lines: [CSV, 'sort -t, -k2 -n p.csv', 'sort -t, -k1,1 -k2,2n p.csv', 'sort -t, -k3 p.csv',
        'tail -n +2 p.csv | sort -t, -k2nr', 'printf "b 2\\na 10\\nc 1\\n" | sort -k2 -n', 'sort nope; echo $?']},
    {name: 'sort-misc', lines: ['printf "1K\\n2M\\n512\\n3G\\n" | sort -h', 'printf "c\\nb\\na\\n" > f; sort -o f f; cat f',
        'printf "x\\ny\\n" | sort -c; echo $?', 'printf "b\\na\\n" | sort -c; echo $?',
        'printf "v1.10\\nv1.9\\nv1.2\\n" | sort -V']},
    {name: 'uniq-opts', lines: ['printf "a\\na\\nA\\nb\\nb\\nb\\n" > u', 'uniq u', 'uniq -i u', 'uniq -c u',
        'uniq u out; cat out']},

    // Cut and tr.
    {name: 'cut', lines: [CSV, 'cut -d, -f1 p.csv', 'cut -d, -f1,3 p.csv', 'cut -d, -f2- p.csv', 'cut -c1-3 p.csv',
        'echo "a:b:c" | cut -d: -f2', 'echo abc | cut -f1', 'cut -d, p.csv; echo $?', 'cut -d, -s -f2 <<< "no comma"']},
    {name: 'tr', lines: ['echo hello | tr a-z A-Z', 'echo "a  b   c" | tr -s " "', 'echo hello | tr -d l', 'echo abc | tr abc xyz',
        'echo "Hello 123" | tr -cd "0-9\\n"', 'echo hello | tr "[:lower:]" "[:upper:]"', 'echo a,b,c | tr , "\\n"',
        'tr; echo $?']},

    // Sed.
    {name: 'sed-subst', lines: [LOG, 'sed "s/404/NOT FOUND/" a.log', 'sed "s/0/o/g" a.log', 'sed -n "/404/p" a.log',
        'sed "2d" a.log', 'sed "2,4d" a.log', 'sed -n "2,3p" a.log', "sed '$d' a.log", 'sed "/^2/d" a.log']},
    {name: 'sed-more', lines: [LOG, 'sed -e "s/ /|/" -e "s/ /|/" a.log', 'sed -E "s/([0-9]+) (.*)/\\2 \\1/" a.log',
        'sed "s/\\(...\\)/[\\1]/" a.log', 'sed "s/x*/-/g" <<< abc', 'sed "s#/#_#g" a.log', 'sed "1i\\\\header" a.log',
        'sed "\\$a\\\\footer" a.log', 'sed "y/abc/xyz/" <<< aabbcc', 'sed = a.log | head -4', 'sed "s/.*/\\U&/" <<< up']},
    {name: 'sed-inplace', lines: [LOG, 'sed -i "s/200/OK/" a.log; cat a.log', 'sed -i.bak "1d" a.log; cat a.log a.log.bak',
        'sed "s/a" a.log; echo $?', "sed -n '$=' a.log", 'sed q a.log', 'sed 2q a.log']},

    // Awk.
    {name: 'awk-fields', lines: [LOG, 'awk "{print \\$1}" a.log', 'awk \'{print $2, $1}\' a.log', 'awk \'$1 == 404\' a.log',
        'awk \'{s += $3} END {print s}\' a.log', 'awk -F, \'{print $2}\' <<< "x,y,z"', 'awk \'{print NR": "$0}\' a.log',
        'awk \'{print NF, $NF}\' a.log', 'awk \'NR > 3\' a.log']},
    {name: 'awk-program', lines: [LOG, 'awk \'BEGIN {print "start"} /404/ {n++} END {print n " missing"}\' a.log',
        'awk \'{c[$1]++} END {for (k in c) print k, c[k]}\' a.log | sort',
        'awk \'{if ($3 > 6) print $2; else print "small"}\' a.log', 'awk \'{printf "%-12s|%3d\\n", $2, $3}\' a.log',
        'awk \'{print length($2), toupper($2), substr($2, 2, 3)}\' a.log', 'awk -v x=5 \'BEGIN {print x * 2, 7 / 2, 2 ^ 10}\'',
        'awk \'{gsub(/\\//, "#"); print}\' a.log', 'awk \'BEGIN {split("a:b:c", p, ":"); print p[2]; print index("hello", "l")}\'',
        'awk \'BEGIN {OFS="-"} {$1 = $1; print}\' a.log', 'awk \'{print $1 > "out.txt"}\' a.log; cat out.txt',
        'awk \'BEGIN { x = 1; while (x < 100) x *= 3; print x }\'', 'awk \'{ print; }\' nope; echo $?',
        'awk \'{print $1\' a.log; echo $?']},

    // Diff.
    {name: 'diff', lines: ['printf "a\\nb\\nc\\nd\\n" > x; printf "a\\nB\\nc\\nd\\ne\\n" > y', 'diff x y; echo $?',
        'diff x x; echo $?',
        'diff -u x y | tail -n +3', 'diff -q x y; echo $?', 'diff x nope; echo $?', 'printf "q\\n" > z; diff x z',
        'echo A > u1; echo a > u2; diff -i u1 u2; echo $?']},
    {name: 'diff-dirs', lines: ['mkdir d1 d2; echo 1 > d1/f; echo 2 > d2/f; touch d1/only', 'diff d1 d2; echo $?',
        'diff -r d1 d2 | head -3',
        'printf "a\\n" > n1; printf "a" > n2; diff n1 n2']},

    // Tee, seq, nl, rev.
    {name: 'tee', lines: ['echo hi | tee t1 t2', 'cat t1 t2', 'echo more | tee -a t1 > /dev/null; cat t1',
        'echo x | tee /nope/f; echo $?']},
    {name: 'seq', lines: ['seq 3', 'seq 2 5', 'seq 10 -3 1', 'seq -s, 5', 'seq -w 8 11', 'seq 1.5 0.5 3', 'seq; echo $?',
        'seq a; echo $?']},
    {name: 'nl-rev', lines: ['printf "a\\n\\nb\\n" > f', 'nl f', 'nl -ba f', 'nl -w2 -s": " f', 'rev <<< "hello world"', 'rev f']},

    // Colours (the terminal shows them; the grader compares plain text).
    {name: 'ls-color', lines: ['mkdir d; touch f; echo x > s.sh; chmod +x s.sh; ln -s f l; ln -s nope broken',
        'export TERM=xterm-256color; ls --color=always', 'ls -d --color=always d l broken s.sh /tmp', 'ls --color=never',
        'ls --color=auto | cat', 'unset TERM; ls --color=always']},
    {name: 'grep-color', lines: [LOG, 'grep --color=always 404 a.log', 'grep --color=always -n -i "/a" a.log',
        'grep --color=always -o "[0-9]*" <<< "a12b3"', 'grep --color=always x a.log a.log; echo $?']},
];
