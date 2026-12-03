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
 * Differential cases of phase 2, part A: diff, show, log formats and graph, reset, restore, revert, tag, mv, amend.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const REPO = ['git init -q', 'echo a > a.txt', 'git add a.txt', 'git commit -q -m first'];
const TEXT = 'printf "one\\ntwo\\nthree\\nfour\\nfive\\nsix\\nseven\\neight\\nnine\\nten\\n" > n.txt';
const TWO = [...REPO, TEXT, 'git add n.txt', 'git commit -q -m numbers'];
const BRANCHES = [...REPO, 'git switch -q -c f', 'echo f > f; git add f; git commit -q -m f1',
    'echo g > g; git add g; git commit -q -m f2', 'git switch -q main', 'echo m > m; git add m; git commit -q -m m1'];

export const GIT_CASES = [
    // Diff.
    {name: 'git-diff-work', lines: [...TWO, 'sed -i "s/three/THREE/; s/nine/NINE/" n.txt', 'git diff', 'git diff --stat',
        'git diff --name-only', 'git diff --name-status', 'git diff --cached; echo "[$?]"']},
    {name: 'git-diff-staged', lines: [...TWO, 'echo eleven >> n.txt; echo new > new.txt', 'git add .', 'git diff',
        'git diff --staged', 'git diff --cached --stat']},
    {name: 'git-diff-delete-mode', lines: [...TWO, 'rm a.txt; chmod +x n.txt', 'git diff', 'git add -A',
        'git diff --cached --name-status']},
    {name: 'git-diff-commits', lines: [...TWO, 'sed -i "1d" n.txt; git commit -q -am drop', 'git diff HEAD~2 HEAD',
        'git diff HEAD~1..HEAD --stat', 'git diff HEAD~1', 'git diff main~2 -- a.txt']},
    {name: 'git-diff-no-newline', lines: [...REPO, 'printf "x" > a.txt', 'git diff', 'git commit -q -am x',
        'printf "x\\ny\\n" > a.txt', 'git diff']},
    {name: 'git-diff-hunks', lines: ['git init -q', 'seq 1 30 > s.txt', 'git add .', 'git commit -q -m s',
        'sed -i "2s/.*/two/; 15s/.*/fifteen/; 29s/.*/x/" s.txt', 'git diff', 'git diff -U1']},
    {name: 'git-show', lines: [...TWO, 'git show', 'git show --stat HEAD~1', 'git show HEAD:n.txt | head -3',
        'git show -s --format=%s HEAD~1']},
    // Log formats and graph.
    {name: 'git-log-format', lines: [...TWO, 'git log --format="%h %s"', 'git log --pretty=format:"%H|%an|%ae" -1; echo',
        'git log --format="%ad %d" --date=short', 'git log --stat -1', 'git log -p -1 a.txt', 'git log --oneline -- n.txt']},
    {name: 'git-log-graph', lines: [...BRANCHES, 'git log --oneline --graph --all', 'git merge -q --no-edit f',
        'git log --oneline --graph', 'git log --graph --format=%s']},
    {name: 'git-log-graph-linear', lines: [...TWO, 'git log --graph --oneline', 'git log --graph -1']},
    {name: 'git-log-graph-three', lines: [...REPO, 'git branch b; git branch c', 'echo m > m; git add m; git commit -q -m m',
        'git switch -q b', 'echo b > b; git add b; git commit -q -m b', 'git switch -q c', 'echo c > c; git add c; git commit -q -m c',
        'git log --oneline --graph --all', 'git switch -q main', 'git merge -q --no-edit b', 'git merge -q --no-edit c',
        'git log --oneline --graph']},
    // Reset and restore.
    {name: 'git-reset-modes', lines: [...TWO, 'echo x >> a.txt; git commit -q -am third', 'git reset --soft HEAD~1',
        'git status --porcelain', 'git reset HEAD~1', 'git status --porcelain', 'git log --oneline',
        'git reset --hard; git status --porcelain', 'cat a.txt']},
    {name: 'git-reset-hard-commit', lines: [...TWO, 'git reset --hard HEAD~1', 'ls', 'git log --oneline', 'git reset --hard nope']},
    {name: 'git-reset-path', lines: [...TWO, 'echo y >> a.txt; echo z > z.txt', 'git add .', 'git reset a.txt',
        'git status --porcelain', 'git reset -q', 'git status --porcelain']},
    {name: 'git-restore', lines: [...TWO, 'echo bad > n.txt; echo bad2 >> a.txt', 'git add a.txt', 'git restore n.txt',
        'git status --porcelain', 'git restore --staged a.txt', 'git status --porcelain', 'git restore a.txt',
        'git restore --source=HEAD~1 n.txt; ls', 'git status --porcelain', 'git restore nope']},
    // Revert.
    {name: 'git-revert', lines: [...TWO, 'git revert --no-edit HEAD', 'git log --oneline', 'ls', 'git log -1']},
    {name: 'git-revert-conflict', lines: [...TWO, 'sed -i "s/two/TWO/" n.txt; git commit -q -am up',
        'sed -i "s/TWO/2/" n.txt; git commit -q -am again', 'git revert --no-edit HEAD~1', 'git status --porcelain',
        'git revert --abort', 'git status --porcelain', 'git log --oneline']},
    // Tags.
    {name: 'git-tag', lines: [...TWO, 'git tag v1.0 HEAD~1', 'git tag -a v2.0 -m "Release 2"', 'git tag', 'git tag -l "v1*"',
        'git log --oneline --decorate', 'git show v2.0 --stat', 'git rev-parse v2.0^{commit} v1.0', 'git tag v1.0',
        'git tag -d v1.0', 'git tag']},
    {name: 'git-tag-object-hash', lines: [...REPO, 'git tag -a v1 -m "First release"', 'git rev-parse v1', 'git cat-file -t v1']},
    // mv, rm, amend.
    {name: 'git-mv-rm', lines: [...TWO, 'git mv a.txt b.txt', 'git status --porcelain', 'mkdir d; git mv n.txt d/', 'git rm b.txt',
        'git status --porcelain', 'git commit -q -m moves', 'ls -R', 'git rm nope']},
    {name: 'git-amend', lines: [...TWO, 'git commit --amend -m "numbers 1-10"', 'git log --oneline', 'echo z > z; git add z',
        'git commit -q --amend --no-edit', 'git show --stat --format=%s HEAD']},
    {name: 'git-reflog', lines: [...TWO, 'git reset --hard HEAD~1', 'git reflog -n 3']},
    // Part B: Remotes (bare repo, clone, remote, fetch, pull, push, branch -a/-r/-vv, status ahead/behind).
    {name: 'git-remote-basic', lines: [
        'git init -q --bare r.git',
        'mkdir work; cd work',
        ...REPO,
        'git remote add origin ../r.git',
        'git remote',
        'git remote -v',
        'git push -q -u origin main',
        'git status',
        'git branch -a',
        'git branch -r',
        'git branch -vv',
        'git remote remove origin',
        'git remote',
    ]},
    {name: 'git-clone-push-pull', lines: [
        'git init -q --bare remote.git',
        'mkdir a; cd a; git init -q; echo one > f.txt; git add f.txt; git commit -q -m init',
        'git remote add origin ../remote.git; git push -q -u origin main',
        'cd ..; git clone -q remote.git b; cd b',
        'cat f.txt; git status',
        'echo two >> f.txt; git commit -q -am second',
        'git status',
        'git push -q',
        'git status',
        'cd ../a; git fetch -q; git status',
        'git pull -q; cat f.txt; git status',
    ]},
    {name: 'git-push-rejected-and-branch', lines: [
        'git init -q --bare remote.git',
        'mkdir a; cd a; git init -q; echo 1 > f; git add f; git commit -q -m c1',
        'git remote add origin ../remote.git; git push -q -u origin main',
        'cd ..; git clone -q remote.git b; git -C b remote set-url origin ../remote.git',
        'cd a; echo 2 > g; git add g; git commit -q -m c2; git push -q',
        'cd ../b; echo 3 > h; git add h; git commit -q -m c3',
        'git push -q; echo "push=$?"',
        'git fetch -q; git status',
        'git pull -q --no-rebase --no-edit; git push -q; echo "push2=$?"',
        'git switch -q -c feat; echo x > x; git add x; git commit -q -m feat1',
        'git push -q -u origin feat',
        'git branch -vv',
    ]},
    // Part C: cherry-pick, rebase, stash.
    {name: 'git-cherry-pick', lines: [
        ...BRANCHES,
        'git cherry-pick f',
        'git log --oneline',
        'ls',
    ]},
    {name: 'git-cherry-pick-conflict', lines: [
        ...REPO,
        'git switch -q -c f; echo from-f > a.txt; git commit -q -am change-f',
        'git switch -q main; echo from-main > a.txt; git commit -q -am change-main',
        'git cherry-pick f; echo "cp=$?"',
        'git status --porcelain',
        'git cherry-pick --abort',
        'git status --porcelain',
        'git cherry-pick f; echo "cp2=$?"',
        'echo resolved > a.txt; git add a.txt',
        'GIT_EDITOR=true git cherry-pick --continue',
        'git log --oneline',
    ]},
    {name: 'git-rebase-clean', lines: [
        ...BRANCHES,
        'git switch -q f',
        'git rebase main',
        'git log --oneline',
        'git rev-parse HEAD~2 main',
    ]},
    {name: 'git-rebase-conflict', lines: [
        ...REPO,
        'git switch -q -c f; echo f1 > a.txt; git commit -q -am f1; echo f2 > b.txt; git add b.txt; git commit -q -m f2',
        'git switch -q main; echo m1 > a.txt; git commit -q -am m1',
        'git switch -q f',
        'git rebase main; echo "rb=$?"',
        'git status --porcelain',
        'git rebase --abort',
        'git status --porcelain',
        'git rebase main; echo "rb2=$?"',
        'echo both > a.txt; git add a.txt',
        'GIT_EDITOR=true git rebase --continue',
        'git log --oneline',
    ]},
    {name: 'git-rebase-skip', lines: [
        ...REPO,
        'git switch -q -c f; echo same > a.txt; git commit -q -am f1; echo extra > b.txt; git add b.txt; git commit -q -m f2',
        'git switch -q main; echo diff > a.txt; git commit -q -am m1',
        'git switch -q f',
        'git rebase main; echo "rb=$?"',
        'git rebase --skip',
        'git log --oneline',
        'cat a.txt; ls',
    ]},
    {name: 'git-stash', lines: [
        ...TWO,
        'echo wip >> a.txt',
        'git stash',
        'git status --porcelain',
        'git stash list',
        'git stash show',
        'git stash pop',
        'git status --porcelain',
        'cat a.txt',
    ]},
    {name: 'git-stash-options', lines: [
        ...TWO,
        'echo m1 >> a.txt; echo untr > u.txt',
        'git stash push -u -m "work in progress"',
        'git status --porcelain',
        'git stash list',
        'echo m2 >> n.txt',
        'git stash push -m "second"',
        'git stash list',
        'git stash apply stash@{1}',
        'git status --porcelain',
        'git stash drop stash@{0}',
        'git stash list',
        'git stash clear',
        'git stash list',
    ]},
];
