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
 * Differential test cases: every case runs in real bash 5.2 + coreutils 9.4 + git 2.43 (WSL, devtools/shelllab-diff.mjs)
 * and in the ShellLab engine; stdout, stderr, exit status and the final files must be the same.
 *
 * Each line is one command line of the terminal (the virtual clock moves 60 s per line). A case with "known" differs on
 * purpose; the reason is printed and the case is not counted as a failure.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {LANG_CASES} from './cases_lang.mjs';
import {FS_CASES} from './cases_fs.mjs';
import {TEXT_CASES} from './cases_text.mjs';
import {SYS_CASES} from './cases_sys.mjs';
import {GIT_CASES} from './cases_git.mjs';
import {IGNORE_CASES} from './cases_ignore.mjs';
import {BC_CASES} from './cases_bc.mjs';
import {QUOTA_CASES} from './cases_quota.mjs';
import {ACL_CASES} from './cases_acl.mjs';
import {HASH_CASES} from './cases_hash.mjs';
import {OPENSSL_CASES} from './cases_openssl.mjs';
import {GPG_CASES} from './cases_gpg.mjs';
import {RSYNC_CASES} from './cases_rsync.mjs';

const LOG = 'echo -e "200 /index.html\\n404 /missing\\n500 /api/err\\n404 /old" > access.log';
const REPO = ['git init -q', 'echo a > a.txt', 'git add a.txt', 'git commit -q -m first'];

const BASE_CASES = [
    // Words, quoting and variables.
    {name: 'pwd', lines: ['pwd']},
    {name: 'echo', lines: ['echo hello   world']},
    {name: 'echo-n', lines: ['echo -n abc; echo def']},
    {name: 'echo-e', lines: ['echo -e "a\\tb\\nc"']},
    {name: 'quotes', lines: [`echo 'a  b' "c  d" e\\ f`]},
    {name: 'escapes', lines: ['echo a\\$b "c\\"d" \'e\\f\'']},
    {name: 'variables', lines: ['X=5; echo $X ${X}x "$X"']},
    {name: 'unset-variable', lines: ['echo "[$NOPE]" [$NOPE]']},
    {name: 'field-splitting', lines: ['V="a   b"; touch $V; ls']},
    {name: 'quoted-no-split', lines: ['V="a   b"; touch "$V"; ls']},
    {name: 'status-variable', lines: ['false; echo $?; true; echo $?']},
    {name: 'and-or', lines: ['true && echo yes || echo no; false && echo yes || echo no']},
    {name: 'sequence', lines: ['echo a; echo b']},
    {name: 'comment', lines: ['echo a # comment']},
    {name: 'export', lines: ['export A=1; echo $A']},
    {name: 'assignment-prefix', lines: ['A=1; A=2 echo $A']},
    {name: 'tilde', lines: ['echo ~ ~/x']},
    {name: 'whoami', lines: ['whoami']},
    {name: 'not-found', lines: ['nope; echo $?']},
    {name: 'syntax-error', lines: ['echo a | | b']},
    {name: 'exit', lines: ['echo a; exit 3; echo b']},

    // Redirections and pipes.
    {name: 'redirect-out', lines: ['echo hi > f; cat f']},
    {name: 'redirect-append', lines: ['echo a > f; echo b >> f; cat f']},
    {name: 'redirect-in', lines: ['echo abc > f; wc -c < f']},
    {name: 'redirect-err', lines: ['cat nope 2> err; cat err']},
    {name: 'redirect-both', lines: ['cat nope > all 2>&1; cat all']},
    {name: 'redirect-order', lines: ['cat nope 2>&1 > out; echo ---; cat out']},
    {name: 'redirect-amp', lines: ['cat nope &> both; cat both']},
    {name: 'redirect-truncates', lines: ['echo abc > f; cat f > f; wc -c f']},
    {name: 'redirect-to-dir', lines: ['mkdir d; echo x > d']},
    {name: 'redirect-missing-dir', lines: ['echo x > nope/f']},
    {name: 'pipe', lines: ['echo -e "b\\na\\nc" | grep -v a']},
    {name: 'pipe-wc', lines: ['echo -e "x\\ny\\nz" | wc -l']},
    {name: 'pipe-chain', lines: ['echo -e "a\\nb\\na" | grep a | wc -l']},
    {name: 'pipe-stderr', lines: ['cat nope | wc -l']},

    // cd.
    {name: 'cd', lines: ['mkdir d; cd d; pwd; cd ..; pwd']},
    {name: 'cd-dash', lines: ['mkdir d', 'cd d', 'cd -', 'pwd']},
    {name: 'cd-missing', lines: ['cd nope; echo $?']},
    {name: 'cd-file', lines: ['touch f; cd f']},
    {name: 'cd-home', lines: ['mkdir d; cd d; cd ~; pwd']},
    {name: 'cd-in-pipe', lines: ['mkdir d; cd d | true; pwd']},

    // mkdir, touch.
    {name: 'mkdir-exists', lines: ['mkdir d; mkdir d']},
    {name: 'mkdir-no-parent', lines: ['mkdir a/b']},
    {name: 'mkdir-p', lines: ['mkdir -p a/b/c; ls -R']},
    {name: 'mkdir-p-file', lines: ['touch f; mkdir -p f/g']},
    {name: 'mkdir-m', lines: ['mkdir -m 700 d; ls -ld d']},
    {name: 'touch', lines: ['touch a b c; ls']},
    {name: 'touch-no-dir', lines: ['touch x/y']},

    // ls.
    {name: 'ls-hidden', lines: ['touch .h v; ls; ls -a; ls -A']},
    {name: 'ls-long', lines: ['echo abc > f; mkdir d; ls -l']},
    {name: 'ls-missing', lines: ['ls nope; echo $?']},
    {name: 'ls-operands', lines: ['mkdir d e; touch d/x f; ls d f e']},
    {name: 'ls-d', lines: ['mkdir d; ls -d d']},
    {name: 'ls-sort', lines: ['touch B a _c 1; ls']},
    {name: 'ls-human', lines: ['mkdir d; ls -lh']},
    {name: 'ls-recursive', lines: ['mkdir -p a/b; touch a/f; ls -R']},
    {name: 'ls-classify', lines: ['mkdir d; touch f g; chmod +x f; ls -F']},

    // Globbing.
    {name: 'glob-star', lines: ['touch a.txt b.txt c.log; ls *.txt']},
    {name: 'glob-question', lines: ['touch a1 a2 a10; echo a?']},
    {name: 'glob-no-match', lines: ['echo *.zzz']},
    {name: 'glob-bracket', lines: ['touch a b c; echo [ab]']},
    {name: 'glob-hidden', lines: ['touch .x y; echo *']},
    {name: 'glob-dir', lines: ['mkdir -p d/e; touch d/f; echo d/*']},
    {name: 'glob-quoted', lines: ['touch a; echo "*" \'*\' *']},

    // cat, grep, wc.
    {name: 'cat-n', lines: ['echo -e "a\\nb" > f; cat -n f']},
    {name: 'cat-missing', lines: ['cat nope; echo $?']},
    {name: 'cat-dir', lines: ['mkdir d; cat d']},
    {name: 'cat-many', lines: ['echo a > x; echo b > y; cat x y']},
    {name: 'cat-dash', lines: ['echo in | cat -']},
    {name: 'grep', lines: [LOG, 'grep 404 access.log']},
    {name: 'grep-count', lines: [LOG, 'grep -c 404 access.log; grep -vc 404 access.log']},
    {name: 'grep-redirect', lines: [LOG, 'grep 404 access.log > errors.txt; chmod 600 errors.txt; ls -l errors.txt']},
    {name: 'grep-i', lines: ['echo -e "Apple\\napple\\nAPPLE\\npear" | grep -i apple']},
    {name: 'grep-n-many', lines: ['echo a > x; echo a > y; grep -n a x y']},
    {name: 'grep-no-match', lines: ['echo a | grep b; echo $?']},
    {name: 'grep-missing', lines: ['grep a nope; echo $?']},
    {name: 'grep-bre-plus', lines: ['echo -e "a+b\\naab" | grep "a+b"']},
    {name: 'grep-ere-plus', lines: ['echo -e "a+b\\naab" | grep -E "a+b"']},
    {name: 'grep-bre-escaped-plus', lines: ['echo -e "a+b\\naab" | grep "a\\+b"']},
    {name: 'grep-anchor', lines: ['echo -e "start x\\nx start" | grep "^start"']},
    {name: 'grep-o', lines: ['echo "a1b22c333" | grep -o "[0-9]\\+"']},
    {name: 'grep-w', lines: ['echo -e "cat\\ncatalog" | grep -w cat']},
    {name: 'grep-l', lines: ['echo hit > x; echo miss > y; grep -l hit x y']},
    {name: 'grep-class', lines: ['echo -e "ab1\\nxyz" | grep "[[:digit:]]"']},
    {name: 'grep-alternation', lines: ['echo -e "foo\\nbar\\nbaz" | grep -E "foo|baz"']},
    {name: 'grep-recursive', lines: ['mkdir d; echo hit > d/a; echo miss > d/b; grep -r hit d']},
    {name: 'wc', lines: ['echo -e "one two\\nthree" > f; wc f']},
    {name: 'wc-total', lines: ['echo a > x; echo bb cc > y; wc x y']},
    {name: 'wc-stdin', lines: ['echo a b c | wc -w']},
    {name: 'wc-width', lines: ['echo 0123456789012345 > f; wc f; wc -lw f']},
    {name: 'wc-missing', lines: ['echo a > f; wc nope f; echo $?']},

    // chmod and permissions.
    {name: 'chmod-octal', lines: ['touch f; chmod 755 f; ls -l f']},
    {name: 'chmod-symbolic', lines: ['touch f; chmod u+x,go-r f; ls -l f']},
    {name: 'chmod-umask', lines: ['touch f; chmod 444 f; chmod +w f; ls -l f']},
    {name: 'chmod-equals', lines: ['touch f; chmod a=r f; ls -l f']},
    {name: 'chmod-invalid', lines: ['touch f; chmod xyz f; echo $?']},
    {name: 'chmod-missing', lines: ['chmod 644 nope']},
    {name: 'chmod-recursive', lines: ['mkdir -p d/e; touch d/e/f; chmod -R 700 d; ls -lR d']},
    {name: 'permission-read', lines: ['echo s > f; chmod 000 f; cat f; chmod 600 f']},
    {name: 'permission-dir', lines: ['mkdir d; chmod 555 d; touch d/x; chmod 755 d']},

    // rm.
    {name: 'rm', lines: ['touch a b; rm a; ls']},
    {name: 'rm-dir', lines: ['mkdir d; rm d']},
    {name: 'rm-r', lines: ['mkdir -p d/e; touch d/e/f; rm -r d; ls']},
    {name: 'rm-missing', lines: ['rm nope; rm -f nope; echo $?']},
    {name: 'rm-dot', lines: ['rm -rf .']},

    // Git.
    {name: 'git-first-commit', lines: ['git init', 'echo a > a.txt', 'git add a.txt', 'git commit -m first', 'git log',
        'git rev-parse HEAD']},
    {name: 'git-not-repo', lines: ['git status']},
    {name: 'git-untracked', lines: ['git init -q', 'mkdir -p d/e; touch d/e/x f', 'git status --porcelain', 'git status']},
    {name: 'git-status-mixed', lines: ['git init -q', 'echo a > a; echo b > b', 'git add .', 'git commit -q -m one',
        'echo a2 >> a; echo c > c; rm b', 'git add c', 'git status --porcelain', 'git status', 'git status -s']},
    {name: 'git-nothing-to-commit', lines: ['git init -q', 'git commit -m x', 'echo a > a', 'git commit -m x', 'git add a',
        'git commit -q -m x', 'git commit -m y']},
    {name: 'git-tree-hashes', lines: ['git init -q', 'mkdir -p src/lib; echo x > src/lib/a.js; echo y > src/b.js; echo z > c',
        'git add .', 'git commit -m tree', 'git log --oneline']},
    {name: 'git-branch-switch', lines: [...REPO, 'git branch feature', 'git branch', 'git switch feature', 'git branch',
        'echo f > f.txt', 'git add f.txt', 'git commit -q -m feat', 'git switch main', 'ls', 'git log --oneline --all']},
    {name: 'git-ff-merge', lines: [...REPO, 'git switch -c feature', 'echo f > f.txt', 'git add .', 'git commit -q -m feat',
        'git switch main', 'git merge feature', 'git log --oneline', 'ls']},
    {name: 'git-3way-merge', lines: [...REPO, 'git branch feature', 'echo m > m.txt', 'git add .', 'git commit -q -m main-work',
        'git switch feature', 'echo f > f.txt', 'git add .', 'git commit -q -m feature-work', 'git switch main',
        'git merge --no-edit feature', 'git log --oneline', 'git log -1', 'ls']},
    {name: 'git-merge-same-file-clean', lines: ['git init -q', 'echo -e "1\\n2\\n3\\n4\\n5\\n6\\n7" > n.txt', 'git add .',
        'git commit -q -m base', 'git switch -c f', 'echo -e "1\\nTWO\\n3\\n4\\n5\\n6\\n7" > n.txt', 'git commit -q -am two',
        'git switch main', 'echo -e "1\\n2\\n3\\n4\\n5\\n6\\nSEVEN" > n.txt', 'git commit -q -am seven',
        'git merge --no-edit f', 'cat n.txt', 'git log --oneline']},
    {name: 'git-conflict', lines: [...REPO, 'git switch -c feature', 'echo feature > a.txt', 'git commit -q -am feature',
        'git switch main', 'echo main > a.txt', 'git commit -q -am main', 'git merge feature', 'cat a.txt',
        'git status --porcelain', 'git status', 'git commit -m x', 'echo resolved > a.txt', 'git add a.txt', 'git status',
        'git commit -q -m merged', 'git log --oneline']},
    {name: 'git-conflict-context', lines: ['git init -q', 'echo -e "top\\nmiddle\\nbottom" > t.txt', 'git add .',
        'git commit -q -m base', 'git switch -c f', 'echo -e "top\\nTHEIRS\\nbottom" > t.txt', 'git commit -q -am f',
        'git switch main', 'echo -e "top\\nOURS\\nbottom" > t.txt', 'git commit -q -am m', 'git merge f', 'cat t.txt']},
    {name: 'git-add-add-conflict', lines: [...REPO, 'git switch -c f', 'echo one > n.txt', 'git add .', 'git commit -q -m f',
        'git switch main', 'echo two > n.txt', 'git add .', 'git commit -q -m m', 'git merge f', 'cat n.txt',
        'git status --porcelain']},
    {name: 'git-merge-abort', lines: [...REPO, 'git switch -c f', 'echo f > a.txt', 'git commit -q -am f', 'git switch main',
        'echo m > a.txt', 'git commit -q -am m', 'git merge f', 'git merge --abort', 'cat a.txt', 'git status']},
    {name: 'git-switch-carry', lines: [...REPO, 'echo change >> a.txt', 'git switch -c topic', 'git status --porcelain']},
    {name: 'git-switch-blocked', lines: [...REPO, 'git switch -c f', 'echo f > a.txt', 'git commit -q -am f',
        'git switch main', 'echo dirty > a.txt', 'git switch f', 'git branch']},
    {name: 'git-branch-delete', lines: [...REPO, 'git branch merged', 'git switch -c open', 'echo o > o.txt', 'git add .',
        'git commit -q -m open', 'git switch main', 'git branch -d merged', 'git branch -d open', 'git branch -D open',
        'git branch -d main', 'git branch']},
    {name: 'git-branch-errors', lines: ['git init -q', 'git branch x', ...REPO.slice(1), 'git branch first',
        'git branch first', 'git switch nope']},
    {name: 'git-commit-all-delete', lines: [...REPO, 'echo b > b.txt; git add b.txt; git commit -q -m b', 'rm a.txt',
        'echo b2 >> b.txt', 'git commit -a -m update']},
    {name: 'git-rename', lines: [...REPO, 'cat a.txt > b.txt; rm a.txt', 'git add -A', 'git commit -m rename',
        'mkdir d; cat b.txt > d/c.txt; rm b.txt', 'git add .', 'git commit -m move']},
    {name: 'git-mode-change', lines: [...REPO, 'chmod +x a.txt', 'git status --porcelain', 'git commit -a -m exec']},
    {name: 'git-subdir-status', lines: ['git init -q', 'mkdir d; touch d/x top', 'cd d', 'git status', 'git status -s',
        'git status --porcelain']},
    {name: 'git-restore-file', lines: [...REPO, 'echo broken > a.txt', 'git checkout -- a.txt', 'cat a.txt',
        'git status --porcelain']},
    {name: 'git-log-options', lines: [...REPO, 'echo b > b; git add b; git commit -q -m second',
        'echo c > c; git add c; git commit -q -m third', 'git log -2 --oneline', 'git log -n 1', 'git rev-parse --short HEAD~1',
        'git rev-parse --abbrev-ref HEAD']},
    {name: 'git-merge-up-to-date', lines: [...REPO, 'git branch old', 'git merge old', 'git switch -c side',
        'echo s > s; git add s; git commit -q -m s', 'git switch main', 'echo m > m; git add m; git commit -q -m m',
        'git merge --ff-only side; echo $?']},
    {name: 'git-merge-into-branch', lines: [...REPO, 'git switch -c dev', 'echo d > d; git add d; git commit -q -m d',
        'git switch -c feat main', 'echo f > f; git add f; git commit -q -m f', 'git switch dev', 'git merge --no-edit feat',
        'git log -1 --oneline']},
    {name: 'git-commit-multi-message', lines: [...REPO, 'echo b > b; git add b', 'git commit -q -m "Title" -m "Body line"',
        'git log -1']},
];

export const CASES = [...BASE_CASES, ...LANG_CASES, ...FS_CASES, ...TEXT_CASES, ...SYS_CASES, ...GIT_CASES, ...IGNORE_CASES,
    ...ACL_CASES, ...BC_CASES,
    ...QUOTA_CASES, ...HASH_CASES, ...OPENSSL_CASES, ...GPG_CASES, ...RSYNC_CASES];
