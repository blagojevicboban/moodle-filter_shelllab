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
 * Differential cases of the shell language (phase 1): compound commands, functions, expansions, scripts.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const SCRIPT = 'cat > s.sh <<\'EOF\'\necho "args: $#"\necho "first: $1"\nfor a in "$@"; do echo "[$a]"; done\nEOF';

export const LANG_CASES = [
    // Compound commands.
    {name: 'if-else', lines: ['if [ -d /tmp ]; then echo yes; else echo no; fi', 'if [ -f /nope ]; then echo yes; else echo no; fi']},
    {name: 'if-elif', lines: ['x=5; if [ $x -lt 3 ]; then echo small; elif [ $x -lt 10 ]; then echo mid; else echo big; fi']},
    {name: 'if-multiline', lines: ['if true\nthen\n  echo one\n  echo two\nfi']},
    {name: 'if-status', lines: ['if false; then echo x; fi; echo $?', 'if grep -q a /nope 2>/dev/null; then :; else echo $?; fi']},
    {name: 'for-list', lines: ['for f in a b c; do echo "item $f"; done']},
    {name: 'for-glob', lines: ['touch x.txt y.txt z.log', 'for f in *.txt; do echo $f; done']},
    {name: 'for-multiline', lines: ['for i in 1 2 3\ndo\n  echo "n=$i"\ndone']},
    {name: 'for-arith', lines: ['for ((i=0; i<3; i++)); do echo $i; done', 'for ((i=10; i>0; i-=4)); do echo $i; done']},
    {name: 'while-counter', lines: ['i=0; while [ $i -lt 3 ]; do echo $i; i=$((i+1)); done']},
    {name: 'until-loop', lines: ['n=3; until [ $n -eq 0 ]; do echo $n; n=$((n-1)); done']},
    {name: 'while-read-file', lines: ['echo -e "anna 1\\nbob 2\\ncid 3" > d.txt',
        'while read name n; do echo "$n:$name"; done < d.txt']},
    {name: 'while-read-pipe', lines: ['echo -e "x\\ny" | while read l; do echo "<$l>"; done']},
    {name: 'break-continue', lines: ['for i in 1 2 3 4 5; do [ $i -eq 2 ] && continue; [ $i -eq 4 ] && break; echo $i; done']},
    {name: 'break-nested', lines: ['for a in 1 2; do for b in x y z; do [ $b = y ] && break 2; echo $a$b; done; done; echo end']},
    {name: 'case', lines: ['for x in apple 42 zz B; do case $x in a*) echo fruit;; [0-9]*) echo num;; z|B) echo letter;; ' +
        '*) echo other;; esac; done']},
    {name: 'case-multiline', lines: ['v=stop\ncase "$v" in\n  start)\n    echo starting\n    ;;\n  stop|halt)\n' +
        '    echo stopping\n    ;;\nesac']},
    {name: 'group-redirect', lines: ['{ echo a; echo b; } > out.txt', 'cat out.txt']},
    {name: 'subshell', lines: ['x=1; (x=2; cd /tmp; echo $x $PWD); echo $x $PWD']},
    {name: 'pipe-subshell', lines: ['x=1; echo 5 | read x; echo $x']},
    {name: 'negation', lines: ['! false; echo $?', '! true; echo $?']},

    // Functions.
    {name: 'function', lines: ['greet() { echo "Hello, $1"; return 3; }', 'greet World; echo $?']},
    {name: 'function-keyword', lines: ['function add { echo $(( $1 + $2 )); }', 'add 2 40']},
    {name: 'function-local', lines: ['x=1; f() { local x=2; echo $x; y=3; }; f; echo $x $y']},
    {name: 'function-recursion', lines: ['fact() { if [ $1 -le 1 ]; then echo 1; else echo $(( $1 * $(fact $(( $1 - 1 ))) )); fi; }',
        'fact 6']},
    {name: 'function-args', lines: ['f() { echo "$# $*"; shift; echo "$1"; }; f a b c']},

    // Expansions.
    {name: 'cmdsub', lines: ['n=$(echo abc | wc -c); echo "n=$n"', 'echo "now `echo back`"', 'echo $(echo a; echo b)',
        'echo "$(echo a; echo b)"']},
    {name: 'cmdsub-status', lines: ['x=$(false); echo $?', 'x=$(exit 3); echo $?']},
    {name: 'arith', lines: ['echo $((2+3*4)) $((7/2)) $((7%3)) $((2**10)) $((1<<4)) $((-7/2))',
        'a=7; b=3; echo $((a*b)) $((a > b ? a : b)) $((a == 7)) $(( (a+b) * 2 ))']},
    {name: 'arith-command', lines: ['((x=5, x*=2)); echo $x', '((x > 100)); echo $?', 'let y=3+4 z=y*2; echo $y $z',
        'i=5; ((i++)); ((++i)); echo $i']},
    {name: 'arith-error', lines: ['echo $((10/0)); echo after', 'echo $((1 +))']},
    {name: 'arith-bases', lines: ['echo $((0x1f)) $((010)) $((2#101)) $((16#ff))']},
    {name: 'param-ops', lines: ['f=report.tar.gz; echo ${f%.gz} ${f%%.*} ${f#*.} ${f##*.} ${#f}',
        'echo ${u:-default} ${u:=set}; echo $u', 'e=; echo "[${e:-x}] [${e-y}] [${e:+z}] [${f:+z}]"']},
    {name: 'param-string', lines: ['s=hello; echo ${s^^} ${s:1:3} ${s: -2} ${s/l/L} ${s//l/L} ${s^}',
        'p=/home/student/doc.txt; echo ${p##*/} ${p%/*}']},
    {name: 'param-error', lines: ['echo ${nothing:?is missing}; echo after']},
    {name: 'brace-expansion', lines: ['echo {a,b,c}.txt file{1..3} {5..1} {a..e..2} {01..03} x{,y}',
        'mkdir -p proj/{src,docs}/v{1,2}', 'ls -R proj']},
    {name: 'heredoc', lines: ['x=5; cat <<EOF\nvalue $x\n$(echo sub)\n\\$x literal\nEOF', 'cat <<\'EOF\'\nno $x here\nEOF']},
    {name: 'heredoc-tabs', lines: ['cat <<-END\n\tindented\n\t\tdeeper\n\tEND']},
    {name: 'herestring', lines: ['wc -w <<< "one two three"', 'read a b <<< "first second"; echo $b-$a']},
    {name: 'ifs', lines: ['IFS=: read a b c <<< "x:y:z"; echo "$b"', 'line="a,b,,d"; IFS=,; for f in $line; do echo "[$f]"; done']},
    {name: 'quoted-at', lines: ['set -- "a b" c; for x in "$@"; do echo "[$x]"; done; for x in $@; do echo "<$x>"; done',
        'echo "$*" $#']},
    {name: 'ansi-c-quote', lines: ["echo $'tab\\there' $'q\\'s'"]},

    // Tests.
    {name: 'test-errors', lines: ['[ 1 -eq a ]; echo $?', '[ -f nope ]; echo $?', '[ abc; echo $?', '[ a = a -a b != c ]; echo $?',
        'test 3 -gt 2 && echo gt']},
    {name: 'test-files', lines: ['touch f; mkdir d; ln -s f l', 'for p in f d l nope; do [ -e $p ] && echo "$p e"; [ -f $p ] && ' +
        'echo "$p f"; [ -d $p ] && echo "$p d"; [ -L $p ] && echo "$p L"; done', '[ -s f ] || echo empty', '[ -x d ] && echo x']},
    {name: 'test-strings', lines: ['a=""; [ -z "$a" ] && echo z; [ -n "$a" ] || echo n; [ "$a" = "" ] && echo eq',
        '[ abc \\< abd ] && echo lt']},
    {name: 'double-bracket', lines: ['[[ hello == h* ]] && echo match', '[[ abc =~ ^a(b)c$ ]] && echo re', '[[ 2 -lt 10 ]] && echo lt',
        '[[ b > a ]] && echo gt', '[[ -d /tmp && ! -f /tmp ]] && echo dir', 'x="a b"; [[ $x == "a b" ]] && echo quoted']},

    // Scripts.
    {name: 'script-args', lines: [SCRIPT, 'bash s.sh one "two three"', 'sh s.sh']},
    {name: 'script-exec', lines: [SCRIPT, './s.sh a; echo $?', 'chmod +x s.sh', './s.sh a b; echo $?']},
    {name: 'script-error-line', lines: ['echo -e "echo start\\nnope\\necho end" > e.sh', 'bash e.sh; echo $?']},
    {name: 'script-exit', lines: ['echo -e "echo in\\nexit 4\\necho never" > x.sh', 'bash x.sh; echo $?', 'echo still here']},
    {name: 'script-set-e', lines: ['echo -e "set -e\\necho one\\nfalse\\necho two" > e.sh', 'bash e.sh; echo $?']},
    {name: 'script-xtrace', lines: ['echo -e "set -x\\nx=\\"a b\\"\\necho \\$x" > t.sh', 'bash t.sh']},
    {name: 'script-syntax', lines: ['echo -e "if true; then\\necho a\\nfi fi" > b.sh', 'bash b.sh; echo $?']},
    {name: 'script-vars-isolated', lines: ['echo "Z=1; cd /tmp" > v.sh', 'bash v.sh; echo "[$Z]" $PWD', 'source v.sh; echo "[$Z]" $PWD']},
    {name: 'script-missing', lines: ['bash nope.sh; echo $?', './nope.sh; echo $?', 'mkdir dd; ./dd; echo $?']},
    {name: 'eval', lines: ['cmd="echo hi there"; eval $cmd', 'v=x; eval "$v=42"; echo $x']},
    {name: 'type', lines: ['type cd if ls', 'f() { :; }; type f', 'type nope; echo $?']},
    {name: 'unset', lines: ['a=1; unset a; echo "[$a]"', 'f() { echo f; }; unset -f f; f; echo $?']},
    {name: 'readonly', lines: ['readonly R=1; R=2; echo $R', 'unset R; echo $?']},
    {name: 'exit-numeric', lines: ['bash -c "exit 300"; echo $?', 'bash -c "exit abc"; echo $?']},
    {name: 'bash-c', lines: ['bash -c \'echo $0 $1 $2\' name one two', 'bash -c "nope"; echo $?']},
    {name: 'local-outside', lines: ['local x=1; echo $?']},
];
