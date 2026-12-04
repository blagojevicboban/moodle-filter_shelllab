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
 * Differential cases of .gitignore, check-ignore, rm --cached, clean, describe and semantic version tags.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const REPO = ['git init -q', 'echo a > a.txt', 'git add a.txt', 'git commit -q -m first'];
/** A project with build output, logs and secrets next to the sources. */
const PROJECT = [...REPO, 'mkdir -p src build/out logs docs/api src/tmp',
    'touch src/main.c src/util.c build/app build/out/x.o logs/a.log debug.log keep.log .env docs/guide.md docs/api/ref.md',
    'touch src/tmp/t.c root.txt src/root.txt'];
const RULES = 'printf "# build output\\n*.log\\n!keep.log\\nbuild/\\n/root.txt\\n.env\\ndocs/*.md\\n**/tmp\\n" > .gitignore';

export const IGNORE_CASES = [
    // .gitignore and status.
    {name: 'git-ignore-status', lines: [...PROJECT, 'git status', RULES, 'git status', 'git status --porcelain',
        'git status --short --ignored']},
    {name: 'git-ignore-add', lines: [...PROJECT, RULES, 'git add .', 'git status --short', 'git add debug.log; echo "[$?]"',
        'git add -f debug.log', 'git add build logs; echo "[$?]"', 'git status --short']},
    {name: 'git-ignore-add-all', lines: [...PROJECT, RULES, 'git add -A', 'git commit -q -m all', 'git ls-files',
        'git status --short --ignored']},
    {name: 'git-ignore-patterns', lines: ['git init -q', 'mkdir -p a/b/c x/a/b',
        'touch a/f.txt a/b/f.txt a/b/c/f.txt x/a/b/f.txt x/a/f.txt top.tmp a/b/g.tmp "sp ace" "#hash" f.bak',
        'printf "a/**/f.txt\\n*.tmp\\n!a/b/*.tmp\\nsp\\\\ ace\\n\\\\#hash\\n*.ba[kc]\\n" > .gitignore',
        'git status --short --ignored', 'git check-ignore -v a/f.txt a/b/c/f.txt x/a/b/f.txt top.tmp a/b/g.tmp "sp ace" "#hash" f.bak']},
    {name: 'git-ignore-dir-negation', lines: ['git init -q', 'mkdir -p logs/keep', 'touch logs/a.log logs/keep/b.log',
        'printf "logs/\\n!logs/keep/\\n" > .gitignore', 'git status --short --ignored',
        'printf "logs/*\\n!logs/keep/\\n" > .gitignore', 'git status --short --ignored', 'git status --ignored']},
    {name: 'git-ignore-nested', lines: [...REPO, 'mkdir -p web/static', 'touch web/a.css web/a.min.css web/static/b.min.css x.min.css',
        'printf "*.min.css\\n" > web/.gitignore', 'git status --short --ignored', 'cd web; git status --short; cd ..',
        'echo x.min.css > .git/info/exclude', 'git status --short --ignored', 'git check-ignore -v x.min.css web/a.min.css']},
    {name: 'git-ignore-excludesfile', lines: [...REPO, 'touch .DS_Store notes.swp', 'printf ".DS_Store\\n*.swp\\n" > ~/.gitignore_global',
        'git status --short', 'git config core.excludesFile ~/.gitignore_global', 'git status --short --ignored',
        'git check-ignore -v .DS_Store']},
    {name: 'git-ignore-ls-files', lines: [...PROJECT, RULES, 'git add .', 'git ls-files', 'git ls-files -o',
        'git ls-files -o --exclude-standard', 'git ls-files -o -i --exclude-standard', 'cd src; git ls-files; git ls-files -o; cd ..',
        'git ls-files src docs']},
    // check-ignore.
    {name: 'git-check-ignore', lines: [...PROJECT, RULES, 'git check-ignore debug.log a.txt build/app; echo "[$?]"',
        'git check-ignore a.txt; echo "[$?]"', 'git check-ignore -v debug.log keep.log build/out/x.o docs/guide.md src/tmp/t.c',
        'git check-ignore -v -n a.txt keep.log debug.log', 'git check-ignore -q debug.log; echo "[$?]"',
        'git check-ignore; echo "[$?]"', 'cd src; git check-ignore -v tmp/t.c root.txt; cd ..']},
    {name: 'git-check-ignore-tracked', lines: [...REPO, 'touch b.log', 'git add b.log', 'git commit -q -m log', 'echo "*.log" > .gitignore',
        'git check-ignore b.log; echo "[$?]"', 'git check-ignore --no-index -v b.log', 'git status --short']},
    // rm --cached: a tracked file that should be ignored.
    {name: 'git-untrack', lines: [...REPO, 'echo SECRET=1 > .env', 'git add .env', 'git commit -q -m env', 'echo .env > .gitignore',
        'git status --short', 'git rm --cached .env', 'git status', 'git add .gitignore', 'git commit -q -m untrack',
        'git ls-files', 'cat .env', 'git status --short --ignored']},
    {name: 'git-untrack-all', lines: [...PROJECT, 'git add -A', 'git commit -q -m everything', RULES, 'git rm -r -q --cached .',
        'git add .', 'git status --short', 'git commit -q -m clean', 'git ls-files']},
    {name: 'git-rm-cached-errors', lines: [...REPO, 'git rm --cached nope; echo "[$?]"', 'mkdir d; touch d/x; git add d; git commit -q -m d',
        'git rm --cached d; echo "[$?]"', 'git rm -r --cached d', 'git status --short']},
    // clean.
    {name: 'git-clean', lines: [...PROJECT, RULES, 'git clean; echo "[$?]"', 'git clean -n', 'git clean -nd', 'git clean -nX',
        'git clean -ndX', 'git clean -nx', 'git clean -f', 'git status --short --ignored', 'git clean -fd',
        'git status --short --ignored', 'git clean -fdX', 'git status --short --ignored']},
    {name: 'git-clean-paths', lines: [...REPO, 'mkdir -p d e', 'touch d/x e/y z', 'git clean -n d', 'git clean -fq z',
        'git clean -df d', 'ls', 'git clean -fdx']},
    // Tags, describe and semantic versions.
    {name: 'git-semver', lines: [...REPO, 'git tag -a v1.0.0-alpha -m "first alpha"', 'echo b >> a.txt; git commit -q -am fix',
        'git tag -a v1.0.0-beta -m beta', 'git tag v1.0.0-rc.1', 'echo c >> a.txt; git commit -q -am final',
        'git tag -a v1.0.0 -m "Release 1.0.0"', 'git tag', 'git tag -l "v1.0.0-*"', 'git log --oneline --decorate',
        'git show v1.0.0 --stat', 'git tag -n', 'git tag -n -l "v1*"']},
    {name: 'git-describe', lines: [...REPO, 'git describe; echo "[$?]"', 'git tag light', 'git describe; echo "[$?]"',
        'git describe --tags', 'git tag -a v0.1.0 -m first', 'git describe', 'echo b >> a.txt; git commit -q -am b',
        'echo c >> a.txt; git commit -q -am c', 'git describe', 'git describe --tags', 'git describe --abbrev=0',
        'git describe --long v0.1.0', 'git describe --always HEAD', 'git tag -a v0.2.0 -m second', 'git describe',
        'git describe HEAD~1', 'git describe --exact-match HEAD~1; echo "[$?]"', 'git describe --match "v0.1*"',
        'echo d >> a.txt', 'git describe --dirty']},
    {name: 'git-describe-always', lines: [...REPO, 'git describe --always', 'git describe --tags; echo "[$?]"']},
];
