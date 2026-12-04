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
 * Differential cases of bc (GNU bc 1.07.1): number systems, scale, functions, the math library and error messages.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

export const BC_CASES = [
    {name: 'bc-bases', lines: ['echo "obase=2; 42" | bc', 'echo "obase=16; 3054" | bc', 'echo "ibase=2; 101010" | bc',
        'echo "ibase=16; obase=2; FF" | bc', 'echo "obase=8; 511" | bc', 'echo "ibase=8; 777" | bc',
        'echo "obase=16; ibase=2; 11111111" | bc', 'echo "ibase=16; 7F + 1" | bc', 'echo "obase=8; ibase=16; FFFF" | bc',
        'echo "ibase=16; FF; F.8; 1G; Z" | bc', 'echo "ibase=16; obase=A; 1F" | bc', 'echo "obase=16; ibase=16; 10" | bc',
        'echo "ibase=2; 1010.101; ibase=16; 0.8; FF.FF" | bc']},
    {name: 'bc-output-bases', lines: ['echo "obase=16; 255; -255.5; obase=2; 5.75" | bc',
        'echo "obase=20; 12345.678" | bc', 'echo "obase=16; scale=10; 1/3" | bc', 'echo "obase=2; 0.1" | bc',
        'echo "obase=3; 100" | bc', 'echo "obase=100; 123456789" | bc', 'echo "obase=36; 1295" | bc',
        'echo "obase=16; -1/3" | bc', 'echo "scale=2; obase=2; -0.75" | bc', 'echo "obase=2; 2^70" | bc',
        'echo "obase=16; 0.5; 15.9375; obase=8; 64.125" | bc']},
    {name: 'bc-scale', lines: ['echo "scale=4; 22/7" | bc', 'echo "10/3" | bc', 'echo "5*1.5" | bc',
        'echo "scale=2; 1.234*1.1" | bc', 'echo "1.234*1.1" | bc', 'echo "scale=2; 0/1; .5; -.5; 1.50; 0.000" | bc',
        'echo "scale=20; 1/7" | bc', 'echo "scale=5; x=1/3; x*3; x+x+x" | bc', 'echo "scale=0; 7/2; -7/2; 7%-2" | bc',
        'echo "-7 % 3; 7.5 % 2; scale=2; 7.5 % 2" | bc', 'echo "scale=3; 10%3; 10.5%3" | bc',
        'echo "x=-3.7; x/1; scale=1; x/1; x%1" | bc', 'echo "scale=2; 100 * 1.07 ^ 5" | bc',
        'echo "r = 2.5; scale = 4; 3.1416 * r^2" | bc']},
    {name: 'bc-power-sqrt', lines: ['echo "3.0^3; 1.5^2; 0.1^3; scale=5; 0.1^3" | bc', 'echo "(-2)^3; 2^64; 2^3^2; -2^2" | bc',
        'echo "2^-1; scale=3; 2^-1; scale=20; 2^-3; 10^-2" | bc', 'echo "2^0.5" | bc',
        'echo "scale=3; -1.5^3; (-1.5)^3; -(1.5^3)" | bc', 'echo "sqrt(2); scale=10; sqrt(2)" | bc',
        'echo "sqrt(144); sqrt(0.25); scale=30; sqrt(3)" | bc', 'echo "scale=100; sqrt(2)" | bc',
        'echo "sqrt(1000000); sqrt(0.0001); scale=4; sqrt(10)" | bc']},
    {name: 'bc-long-lines', lines: ['echo "2^300" | bc', 'echo "2^1000" | bc', 'BC_LINE_LENGTH=0 bc <<< "2^300"',
        'BC_LINE_LENGTH=20 bc <<< "2^100"', 'echo "999999999999999999999999999999999999999999999999999999999999999999999" | bc']},
    {name: 'bc-language', lines: ['printf "a=5\\na++\\na\\n++a\\n(a=7)\\na+=1\\na\\n" | bc',
        'echo "x = 5; y = x * 2; x + y" | bc', 'echo "a=3; b=a++ + ++a; a; b" | bc',
        'echo "1 == 1 && 2; !0; 3 > 2 > 1" | bc', 'echo "x=3; x==3; x!=3; x<=3" | bc',
        'echo "z = 2 || 0; z; 0 && 1/0" | bc', 'echo "a=1;b=2;c=3; a+b*c^2/4%3-1" | bc', 'echo "last; 5; last; ." | bc',
        'echo "length(123.450); scale(123.450); length(0.001); scale(0); length(0)" | bc',
        'echo "length(100); length(0.0100); scale(0.0100)" | bc', 'printf "1.\\n.\\n00012\\n0.00\\n" | bc',
        'echo "abc=3; abc*2" | bc', 'echo "/* c */ 1 # x" | bc', 'printf "5 + \\\\\\n6\\n" | bc']},
    {name: 'bc-control', lines: ['echo "while (i < 3) { i; i += 1 }; for (j=0; j<2; j++) j" | bc',
        'echo "i=10; while (i) { i -= 3; if (i < 2) break; i }" | bc',
        'echo "for (i=1; i<=10; i++) { if (i%2) continue; i }" | bc',
        'echo "if (1 < 2) print \\"y\\n\\" else print \\"n\\n\\"" | bc',
        'echo "for (i = 1; i <= 5; i++) print i^2, \\" \\"; print \\"\\n\\"" | bc',
        'echo "x = 10; while (x > 0) { x = x - 3 }; x" | bc', 'echo "while (1) { x += 1; if (x > 3) break }; x" | bc',
        'printf "1; quit\\n2\\n" | bc', 'printf "if (0) quit\\n3\\n" | bc', 'printf "halt\\n8\\n" | bc']},
    {name: 'bc-functions', lines: ['echo "define fact(n) { if (n <= 1) return 1; return n * fact(n-1); }; fact(20)" | bc',
        'printf "define fib(n) {\\n  if (n < 2) return n\\n  return fib(n-1) + fib(n-2)\\n}\\nfib(15)\\n" | bc',
        'printf "define p(x) {\\n  auto i\\n  for (i = 0; i < x; i++) {\\n    print i, \\" \\"\\n  }\\n  print \\"\\\\n\\"\\n}\\np(5)\\n" | bc',
        'printf "define g(a[]) { return a[1] + a[2]; }\\nq[1]=2; q[2]=5; g(q[])\\n" | bc',
        'printf "define h() { return; }\\nh()\\n" | bc', 'echo "a[3]=4; a[3]+a[2]" | bc',
        'printf "define sq(x) { return x*x; }\\n" > lib.bc; echo "sq(12)" | bc lib.bc',
        'printf "1+1\\nquit\\n" > c.bc; bc c.bc', 'bc nope.bc; echo $?']},
    {name: 'bc-mathlib', lines: ['echo "s(1); c(1); a(1); l(10); e(1); j(1,2)" | bc -l',
        'echo "scale=50; 4*a(1); e(10); l(2); s(-3.5); c(100)" | bc -l', 'echo "4*a(1); sqrt(2); 1/3; e(-1); l(0.5)" | bc -l',
        'echo "scale=10; e(1)" | bc -l', 'echo "l(-1)" | bc -l', 'echo "ibase=16; s(1)" | bc -l',
        'echo "j(0, 1); j(-3, 2); j(2, 3.5)" | bc -l', 'echo "scale" | bc -l', 'echo "e(100)" | bc -l',
        'echo "scale=40; s(0.5); scale=5; c(0); a(-2); l(1); e(0)" | bc -l', 'echo "obase=16; e(1)" | bc -l',
        'bc -l <<< "a(1)*4"', 'echo "3; 4" | bc -q']},
    {name: 'bc-print', lines: ['printf \'print "a\\\\tb\\\\n", 1+1, "\\\\n"\\n"raw\\\\n"\\n\' | bc',
        'echo \'print "Result: ", 6*7, "\\n"\' | bc', 'echo \'"hello"\' | bc', 'echo \'print 1, 2, 3, "\\n"\' | bc']},
    {name: 'bc-errors', lines: ['echo "1/0; 5" | bc', 'printf "x=1/0; 4\\n5\\n" | bc', 'echo "scale=-1" | bc',
        'echo "ibase=1; obase=1" | bc', 'echo "ibase=37; ibase" | bc', 'echo "foo(1)" | bc', 'echo "sqrt(-4)" | bc',
        'echo "2 ^ 2.5" | bc', 'printf "1 +\\n2\\n" | bc', 'printf "1 + * 2\\n7\\n" | bc', 'printf "break\\n9\\n" | bc',
        'printf "continue\\n4\\n" | bc', 'printf "return 5\\n" | bc', 'echo "A=1" | bc', 'printf "1 ~ 2\\n3\\n" | bc',
        'printf "define f(x) { auto y; y = x / 0; return y; }\\nf(3)\\n7\\n" | bc', 'echo "a[-1] = 3" | bc',
        'printf "x = 5; x /= 0\\nx\\n" | bc', 'echo "x = 5; x %= 0" | bc', 'echo "a[2] += 1/0" | bc',
        'echo "for (i=0; i<3; i++) { if (i == 2) 1/0; i }" | bc', 'echo "if (1) { 5 } else { 6 }; 1/0" | bc',
        'echo \'print "x", 1/0, "y\\n"\' | bc', 'echo \'"abc" ; 1/0\' | bc',
        'printf "define h(x) { return (x); }\\nh()\\nh(1,2)\\n" | bc', 'echo "1 2" | bc', 'echo "a[1" | bc']},
];
