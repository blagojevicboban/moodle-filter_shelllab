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
 * Differential cases of md5sum, sha1sum, sha256sum, base64 (coreutils 9.4), xxd 2023-10-25 and od (coreutils 9.4).
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const FILES = 'echo hello > a.txt; echo world > b.txt; printf "" > empty';
const LONG = 'seq 1 60 | tr "\\n" " " > long.txt';
const TEXT = 'printf "Hello, World!\\n\\tTab \\\\ end\\r\\nčćž\\001\\177" > t.bin';

export const HASH_CASES = [
    {name: 'hash-sums', lines: [FILES, 'md5sum a.txt b.txt empty', 'sha1sum a.txt b.txt empty',
        'sha256sum a.txt b.txt empty', 'echo -n abc | sha256sum', 'echo -n abc | md5sum -', 'sha1sum < a.txt',
        'seq 1 2000 | md5sum; seq 1 2000 | sha256sum', 'printf "čćžšđ ✓" | sha256sum; printf "čćžšđ ✓" | md5sum']},
    {name: 'hash-block-edges', lines: ['for n in 55 56 63 64 65 119 120 128; do printf "%0${n}d" 0 | md5sum; done',
        'for n in 55 56 63 64 65 119 120 128; do printf "%0${n}d" 0 | sha256sum; done']},
    {name: 'hash-options', lines: [FILES, 'sha256sum -b a.txt; md5sum -t a.txt', 'sha256sum --tag a.txt b.txt',
        'md5sum --tag a.txt', 'sha1sum --tag - < a.txt', 'sha256sum nope a.txt; echo $?', 'mkdir d; md5sum d; echo $?',
        'sha256sum -q a.txt; echo $?']},
    {name: 'hash-check', lines: [FILES, 'sha256sum a.txt b.txt > SUMS; cat SUMS', 'sha256sum -c SUMS; echo $?',
        'echo changed >> b.txt', 'sha256sum -c SUMS; echo $?', 'sha256sum -c --quiet SUMS; echo $?',
        'sha256sum --check --status SUMS; echo $?', 'rm a.txt', 'sha256sum -c SUMS; echo $?',
        'sha256sum -c --ignore-missing SUMS; echo $?', 'cat SUMS | sha256sum -c -; echo $?']},
    {name: 'hash-check-formats', lines: [FILES, 'md5sum --tag a.txt > T; md5sum -b b.txt >> T; md5sum -c T; echo $?',
        'echo garbage >> T', 'md5sum -c T; echo $?', 'md5sum -c --strict T; echo $?', 'md5sum -c -w T; echo $?',
        'echo junk > J; md5sum -c J; echo $?', 'md5sum -c nope; echo $?', 'sha256sum -c T; echo $?',
        'sha1sum a.txt > S; rm a.txt; sha1sum -c --ignore-missing S; echo $?']},
    {name: 'base64-encode', lines: [FILES, LONG, 'base64 a.txt', 'base64 empty; echo $?', 'echo -n ab | base64',
        'echo -n a | base64', 'base64 long.txt', 'base64 -w 20 long.txt', 'base64 -w0 long.txt; echo',
        'base64 --wrap=0 a.txt; echo', 'printf "čćž ✓" | base64', 'cat a.txt | base64 -']},
    {name: 'base64-decode', lines: [LONG, 'echo aGVsbG8K | base64 -d', 'base64 long.txt | base64 -d | md5sum; md5sum long.txt',
        'echo "YWJj" | base64 --decode; echo', 'printf "YW\\nJj\\n" | base64 -d; echo', 'echo YWI | base64 -d; echo " $?"',
        'echo "YWJj!!" | base64 -d; echo " $?"', 'echo "Y W J j" | base64 -d; echo " $?"',
        'echo "Y W J j" | base64 -di; echo " $?"', 'echo "YWI=YWI=" | base64 -d; echo " $?"',
        'echo "=abc" | base64 -d; echo " $?"', 'base64 nope; echo $?', 'base64 a b; echo $?', 'base64 -w x long.txt; echo $?']},
    {name: 'xxd-dump', lines: [FILES, TEXT, 'xxd a.txt', 'xxd t.bin', 'xxd empty; echo $?', 'echo hi | xxd', 'seq 1 20 | xxd',
        'xxd -p t.bin', 'seq 1 40 | xxd -p', 'xxd -c 8 t.bin', 'xxd -g 1 t.bin', 'xxd -g 4 t.bin', 'xxd -g 0 t.bin',
        'xxd -u t.bin', 'xxd -l 5 t.bin', 'xxd -s 7 t.bin', 'xxd -s -4 t.bin', 'xxd -s 2 -l 6 -c 4 t.bin', 'xxd -p -c 5 t.bin']},
    {name: 'xxd-bits-reverse', lines: [TEXT, 'echo -n AB | xxd -b', 'echo 0123456789 | xxd -b', 'xxd t.bin > t.hex',
        'xxd -r t.hex > copy; md5sum t.bin copy', 'echo 68656c6c6f0a | xxd -r -p', 'echo "68 65 6c" | xxd -r -p; echo',
        'xxd t.bin back.hex; cat back.hex', 'xxd nope; echo $?',
        'echo "00000000: 4869 0a                                  Hi." | xxd -r']},
    {name: 'od-default', lines: [FILES, TEXT, 'od a.txt', 'od t.bin', 'od empty; echo $?', 'echo abc | od', 'od -c t.bin',
        'od -x t.bin', 'od -b a.txt', 'od -d a.txt', 'od a.txt b.txt', 'od nope; echo $?']},
    {name: 'od-types', lines: [TEXT, 'od -t x1 t.bin', 'od -An -t x1 t.bin', 'od -t c t.bin', 'od -t d1 t.bin',
        'od -t u1 t.bin', 'od -t o1 t.bin', 'od -tx2 t.bin', 'od -t x4 t.bin', 'od -t u2 t.bin', 'od -t d4 t.bin',
        'od -A x -t x1 t.bin', 'od -A d -c t.bin', 'od -N 5 -t x1 t.bin', 'od -j 3 -N 4 -c t.bin', 'od -An -c t.bin']},
    {name: 'od-repeats', lines: ['printf "%064d" 0 > z; od -c z', 'od -v -t x1 z', 'printf "%040d" 0 | od -A d -t x1']},
];
