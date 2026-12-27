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
 * Tests of the simulated GitHub: gh issues and pull requests, protected branches, closing keywords and Actions runs.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildShell} from '../../amd/src/config-lazy.js';
import {buildSnapshot} from '../../amd/src/snapshot-lazy.js';

const WORKFLOW = [
    'name: CI',
    'on:',
    '  push:',
    '    branches: [main, "feature/*"]',
    '  pull_request:',
    '    branches: [main]',
    'jobs:',
    '  test:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - name: Run tests',
    '        run: |',
    '          bash test.sh',
    '',
].join('\n');

const scenario = (extra = {}, files = {'app.txt': 'v1\n', 'test.sh': 'test "$(cat app.txt)" = v1\n'}) => ({
    schema: 'shelllab-v1',
    git: {
        path: '/home/student/proj',
        history: [{commit: 'Initial commit', files}],
        remote: Object.assign({path: '/srv/proj.git'}, extra),
    },
});

const make = (cfg) => {
    const sh = buildShell(cfg, {interactive: true, tty: false});
    const run = (line) => {
        const r = sh.run(line);
        return {out: r.out, err: r.err, code: r.code, all: r.out + r.err};
    };
    return {sh, run};
};

test('issue create, list, view, close and comment', () => {
    const {run} = make(scenario());
    run('cd proj');
    assert.match(run('gh issue create --title "Login fails" --body "Steps..."').out, /\/issues\/1\n$/);
    assert.match(run('gh issue create -t "Typo" -l docs -b x').out, /\/issues\/2\n$/);
    const list = run('gh issue list').out.split('\n').filter(Boolean);
    assert.equal(list.length, 2);
    assert.match(list[0], /^2\tOPEN\tTypo\tdocs\t/);
    assert.match(run('gh issue view 1').out, /^title:\tLogin fails\nstate:\tOPEN/);
    assert.match(run('gh issue close 1').err, /Closed issue #1 \(Login fails\)/);
    assert.equal(run('gh issue list').out.split('\n').filter(Boolean).length, 1);
    assert.equal(run('gh issue list --state closed').out.split('\n').filter(Boolean).length, 1);
    assert.match(run('gh issue comment 2 -b "ok"').out, /issuecomment-1/);
    assert.equal(run('gh issue view 9').code, 1);
    assert.match(run('gh issue create').err, /must provide/);
});

test('gh needs a remote', () => {
    const {run} = make({schema: 'shelllab-v1', git: {path: '/home/student/proj', history: [{commit: 'a', files: {'a': '1\n'}}]}});
    run('cd proj');
    assert.match(run('gh issue list').err, /none of the git remotes/);
});

test('branch, push, pull request, merge and closing keyword', () => {
    const {sh, run} = make(scenario());
    run('cd proj');
    run('gh issue create -t "Fix the value" -b "app.txt should say v2"');
    run('git switch -c fix-value');
    run('echo v2 > app.txt');
    run('git commit -qam "Update value. Fixes #1"');
    assert.match(run('gh pr create -t "Update value" -b "Closes #1"').err, /push the current branch/);
    run('git push -u origin fix-value');
    const created = run('gh pr create --title "Update value" --body "Fixes #1"');
    assert.match(created.out, /\/pull\/2\n$/);
    assert.match(run('gh pr create -t x -b y').err, /already exists/);
    assert.match(run('gh pr list').out, /^2\tUpdate value\tfix-value\tOPEN/);
    assert.match(run('gh pr merge 2 --squash --delete-branch').err, /Squashed and merged pull request #2/);
    assert.equal(run('gh issue list').out, '');
    assert.match(run('gh issue view 1').out, /state:\tCLOSED/);
    const snap = buildSnapshot(sh);
    const remote = snap.repos.find((r) => r.bare);
    assert.equal(remote.hub.prs[0].state, 'merged');
    assert.equal(remote.hub.prs[0].method, 'squash');
    assert.equal(remote.hub.issues[0].state, 'closed');
    assert.ok(!remote.refs['refs/heads/fix-value']);
    run('git pull');
    assert.equal(run('cat app.txt').out, 'v2\n');
});

test('a merge commit pull request keeps both histories; conflicts block the merge', () => {
    const {run} = make(scenario());
    run('cd proj');
    run('git switch -c a');
    run('echo A > app.txt');
    run('git commit -qam "A"');
    run('git push -qu origin a');
    run('git switch -q main');
    run('git switch -c b');
    run('echo B > app.txt');
    run('git commit -qam "B"');
    run('git push -qu origin b');
    run('gh pr create -H a -t "A" -b ""');
    run('gh pr create -H b -t "B" -b ""');
    assert.match(run('gh pr merge 1 --merge').err, /Merged pull request #1/);
    const blocked = run('gh pr merge 2');
    assert.equal(blocked.code, 1);
    assert.match(blocked.err, /not mergeable/);
    run('git fetch -q');
    run('git merge origin/main');
    run('echo AB > app.txt');
    run('git add app.txt');
    run('git commit -qm "Resolve"');
    run('git push -q');
    assert.match(run('gh pr merge 2 --merge').err, /Merged pull request #2/);
});

test('rebase merge replays the commits', () => {
    const {run, sh} = make(scenario());
    run('cd proj');
    run('git switch -c f');
    run('echo 1 > one.txt && git add one.txt && git commit -qm one');
    run('echo 2 > two.txt && git add two.txt && git commit -qm two');
    run('git push -qu origin f');
    run('gh pr create -t T -b ""');
    run('gh pr merge 1 --rebase');
    const remote = buildSnapshot(sh).repos.find((r) => r.bare);
    const tip = remote.refs['refs/heads/main'];
    assert.equal(remote.objects[tip].parents.length, 1);
    assert.equal(remote.objects[tip].message, 'two\n');
});

test('protected branch refuses a direct push', () => {
    const {run} = make(scenario({hub: {protected: ['main']}}));
    run('cd proj');
    run('echo v2 > app.txt');
    run('git commit -qam "Direct"');
    const r = run('git push -u origin main');
    assert.equal(r.code, 1);
    assert.match(r.err, /GH006: Protected branch update failed for refs\/heads\/main/);
    assert.match(r.err, /\[remote rejected\] main -> main \(protected branch hook declined\)/);
    run('git switch -c feature');
    assert.equal(run('git push -u origin feature').code, 0);
});

test('required review blocks merge until approved by someone else', () => {
    const {run} = make(scenario({
        ahead: [{branch: 'feat', author: {name: 'ana', email: 'ana@x.org'}, commit: 'Ana work', files: {'ana.txt': 'a\n'}}],
        hub: {protected: ['main'], requireReview: true, prs: [{title: 'Ana work', head: 'feat', author: 'ana'}]},
    }));
    run('cd proj');
    assert.match(run('gh pr list').out, /^1\tAna work\tfeat\tOPEN/);
    const first = run('gh pr merge 1');
    assert.match(first.err, /at least 1 approving review is required/);
    assert.match(run('gh pr review 1 --approve').err, /Approved pull request #1/);
    assert.match(run('gh pr merge 1').err, /Merged pull request #1/);
    assert.match(run('gh pr merge 1').err, /already merged/);
});

test('cannot approve your own pull request', () => {
    const {run} = make(scenario());
    run('cd proj');
    run('git switch -c f');
    run('echo 1 > x && git add x && git commit -qm x');
    run('git push -qu origin f');
    run('gh pr create -t T -b ""');
    assert.match(run('gh pr review 1 --approve').err, /your own pull request/);
    assert.match(run('gh pr review 1 --comment -b "hm"').err, /Reviewed pull request #1/);
});

test('workflow runs on push and pull request; failures are red with a log', () => {
    const {sh, run} = make(scenario({}, {
        'app.txt': 'v1\n', 'test.sh': 'test "$(cat app.txt)" = v1 || { echo "wrong value"; exit 1; }\n',
        '.github/workflows/ci.yml': WORKFLOW,
    }));
    run('cd proj');
    assert.equal(run('gh run list').out, '');
    run('git commit -q --allow-empty -m "Initial commit"');
    run('git push -q origin main');
    const list = run('gh run list').out.split('\n').filter(Boolean);
    assert.equal(list.length, 1);
    assert.match(list[0], /^completed\tsuccess\tInitial commit\tCI\tmain\tpush\t1\t/);
    run('git switch -c feature/x');
    run('echo broken > app.txt');
    run('git commit -qam "Break it"');
    run('git push -qu origin feature/x');
    const view = run('gh run view 2');
    assert.match(view.out, /X feature\/x CI · 2/);
    assert.match(view.out, /X Run tests/);
    assert.match(run('gh run view 2 --log').out, /test\tRun tests\twrong value/);
    assert.equal(run('gh run view 2 --exit-status').code, 1);
    run('gh pr create -t "Break" -b ""');
    assert.match(run('gh run list').out.split('\n')[0], /\tpull_request\t3\t/);
    assert.match(run('gh pr checks 1').out, /^CI\tfail/);
    // The run left no files behind and did not change the shell.
    assert.equal(run('ls /tmp -A').out, '');
    assert.equal(sh.cwd, '/home/student/proj');
    const remote = buildSnapshot(sh).repos.find((r) => r.bare);
    assert.equal(remote.hub.runs.length, 3);
    assert.equal(remote.hub.runs[1].conclusion, 'failure');
});

test('workflow branch filters, env, matrix and needs', () => {
    const yaml = [
        'name: Matrix',
        'on: [push]',
        'env:',
        '  GREETING: hello',
        'jobs:',
        '  build:',
        '    strategy:',
        '      matrix:',
        '        v: [1, 2]',
        '    steps:',
        '      - run: echo "$GREETING ${{ matrix.v }} $GITHUB_REF_NAME $CI"',
        '  after:',
        '    needs: build',
        '    steps:',
        '      - run: exit 3',
        '      - run: echo not reached',
        '      - if: failure()',
        '        run: echo cleanup',
        '  never:',
        '    needs: after',
        '    steps:',
        '      - run: echo x',
        '',
    ].join('\n');
    const {run} = make(scenario({}, {'.github/workflows/m.yml': yaml, 'a': '1\n'}));
    run('cd proj');
    run('git commit -q --allow-empty -m "Go"');
    run('git push -q origin main');
    const log = run('gh run view 1 --log').out;
    assert.match(log, /build \(1\)\tRun echo[^\t]*\thello 1 main true/);
    assert.match(log, /build \(2\)\tRun echo[^\t]*\thello 2 main true/);
    assert.match(log, /after\tRun echo cleanup\tcleanup/);
    assert.doesNotMatch(log, /not reached/);
    const view = run('gh run view 1').out;
    assert.match(view, /- never/);
    assert.match(view, /X after/);
});

test('a broken workflow file is a failed run that names the line', () => {
    const {run} = make(scenario({}, {'.github/workflows/bad.yml': 'on: push\njobs:\n  t:\n  steps: [\n'}));
    run('cd proj');
    run('git commit -q --allow-empty -m "Go"');
    run('git push -q origin main');
    const view = run('gh run view 1').out;
    assert.match(view, /X Invalid workflow file: \.github\/workflows\/bad\.yml: line \d+:/);
});

test('a push to the default branch closes issues named in commits', () => {
    const {run} = make(scenario());
    run('cd proj');
    run('gh issue create -t one -b ""');
    run('gh issue create -t two -b ""');
    run('echo v2 > app.txt');
    run('git commit -qam "Change value, resolves #2"');
    run('git push -q origin main');
    assert.match(run('gh issue view 1').out, /state:\tOPEN/);
    assert.match(run('gh issue view 2').out, /state:\tCLOSED/);
});

test('the snapshot of a repository without GitHub use has no hub', () => {
    const {sh, run} = make(scenario());
    run('cd proj');
    run('git push -q origin main');
    assert.ok(!buildSnapshot(sh).repos.some((r) => r.hub));
});

test('expressions: contains, format, startsWith, &&, || and !', async () => {
    const {evaluate} = await import('../../amd/src/engine/github-lazy.js');
    const ctx = {github: {ref: 'refs/heads/main', event_name: 'push'}, matrix: {os: 'Ubuntu'}, needs: {a: {outputs: {v: '7'}}}};
    assert.equal(evaluate("contains(github.ref, 'MAIN')", ctx), true);
    assert.equal(evaluate("startsWith(github.ref, 'refs/tags/')", ctx), false);
    assert.equal(evaluate("endsWith(matrix.os, 'tu')", ctx), true);
    assert.equal(evaluate("format('{0}-{1}-{{x}}', matrix.os, needs.a.outputs.v)", ctx), 'Ubuntu-7-{x}');
    assert.equal(evaluate("github.event_name == 'push' && !contains(github.ref, 'dev')", ctx), true);
    assert.equal(evaluate("github.event_name == 'pull_request' || matrix.os == 'ubuntu'", ctx), true);
    assert.equal(evaluate("github.nope || 'fallback'", ctx), 'fallback');
});

test('step if with contains and job if, step outputs and job outputs between jobs', () => {
    const yaml = [
        'name: Out',
        'on: push',
        'jobs:',
        '  one:',
        '    outputs:',
        '      version: ${{ steps.v.outputs.version }}',
        '    steps:',
        '      - id: v',
        '        run: echo "version=1.${{ github.run_number }}" >> "$GITHUB_OUTPUT"',
        '      - if: contains(github.ref, \'dev\')',
        '        run: echo dev-only',
        '      - run: echo "got ${{ steps.v.outputs.version }}"',
        '  two:',
        '    needs: one',
        '    steps:',
        '      - run: echo "from ${{ needs.one.outputs.version }}"',
        '  three:',
        '    needs: one',
        '    if: github.ref_name == \'other\'',
        '    steps:',
        '      - run: echo no',
        '',
    ].join('\n');
    const {run} = make(scenario({}, {'.github/workflows/o.yml': yaml, 'a': '1\n'}));
    run('cd proj');
    run('git commit -q --allow-empty -m "Go"');
    run('git push -q origin main');
    const log = run('gh run view 1 --log').out;
    assert.match(log, /one\tRun echo "got[^\t]*\tgot 1\.1/);
    assert.match(log, /two\tRun echo "from[^\t]*\tfrom 1\.1/);
    assert.doesNotMatch(log, /dev-only/);
    assert.match(run('gh run view 1').out, /- three/);
});

test('paths and paths-ignore filters look at the files of the push', () => {
    const only = ['name: Docs', 'on:', '  push:', '    paths: ["docs/**"]', 'jobs:', '  d:', '    steps:', '      - run: echo d', ''].join('\n');
    const ign = ['name: Code', 'on:', '  push:', '    paths-ignore: ["*.md"]', 'jobs:', '  c:', '    steps:', '      - run: echo c', ''].join('\n');
    const {run} = make(scenario({}, {'.github/workflows/d.yml': only, '.github/workflows/c.yml': ign, 'a': '1\n'}));
    run('cd proj');
    run('echo x > README.md');
    run('git add .');
    run('git commit -qm "readme"');
    run('git push -q origin main');
    assert.equal(run('gh run list').out, '');
    run('mkdir docs');
    run('echo y > docs/a.txt');
    run('git add .');
    run('git commit -qm "docs"');
    run('git push -q origin main');
    const names = run('gh run list').out.split('\n').filter(Boolean).map((l) => l.split('\t')[3]).sort();
    assert.deepEqual(names, ['Code', 'Docs']);
});

test('workflow_dispatch: gh workflow list and run with inputs', () => {
    const yaml = [
        'name: Deploy',
        'on:',
        '  workflow_dispatch:',
        '    inputs:',
        '      target:',
        '        required: true',
        '      level:',
        '        default: low',
        'jobs:',
        '  d:',
        '    steps:',
        '      - run: echo "deploy ${{ inputs.target }} ${{ github.event.inputs.level }}"',
        '',
    ].join('\n');
    const plain = ['name: Plain', 'on: push', 'jobs:', '  p:', '    steps:', '      - run: echo p', ''].join('\n');
    const {run} = make(scenario({}, {'.github/workflows/d.yml': yaml, '.github/workflows/p.yml': plain, 'a': '1\n'}));
    run('cd proj');
    assert.match(run('gh workflow list').out, /^Deploy\tactive\t/m);
    assert.match(run('gh workflow run d.yml').err, /Required input 'target' not provided/);
    assert.match(run('gh workflow run d.yml -f nope=1 -f target=x').err, /Unexpected inputs/);
    assert.match(run('gh workflow run p.yml').err, /workflow_dispatch/);
    assert.match(run('gh workflow run d.yml -f target=prod').out, /Created workflow_dispatch event for d\.yml at main/);
    assert.match(run('gh run view 1 --log').out, /deploy prod low/);
    assert.match(run('gh run list').out, /workflow_dispatch/);
});

test('gh pr checkout fetches and switches to the branch; gh api reads the hub', () => {
    const {run} = make(scenario());
    run('cd proj');
    run('git switch -c feat');
    run('echo v2 > app.txt');
    run('git commit -qam "feat"');
    run('git push -q -u origin feat');
    run('gh pr create -t "Feat" -b "b"');
    run('git switch -q main');
    run('git branch -q -D feat');
    const co = run('gh pr checkout 1');
    assert.equal(co.code, 0);
    assert.match(run('git branch').out, /^\* feat$/m);
    const list = JSON.parse(run('gh api repos/{owner}/{repo}/pulls').out);
    assert.equal(list[0].head.ref, 'feat');
    assert.equal(run('gh api repos/{owner}/{repo}/pulls/1 --jq .title').out, 'Feat\n');
    assert.equal(run('gh api user -q .login').out, 'student\n');
    assert.match(run('gh api nope').err, /Not Found/);
});

test('su: two people work on one remote and review each other', () => {
    const {run} = make(scenario({}, {'app.txt': 'v1\n'}));
    run('sudo chmod -R a+rwX /srv');
    run('sudo chmod a+rx /home/student');
    assert.equal(run('sudo useradd -m ana').code, 0);
    run('cd proj');
    run('gh issue create -t "Fix it" -b "b"');
    run('git switch -c fix');
    run('echo v2 > app.txt');
    run('git commit -qam "Fix. Fixes #1"');
    run('git push -q -u origin fix');
    run('gh pr create -t "Fix" -b "Fixes #1"');
    assert.match(run('gh pr review 2 --approve').err, /your own pull request/);
    // The second person reviews from another account.
    assert.equal(run('su ana').code, 0);
    assert.equal(run('whoami').out, 'ana\n');
    assert.equal(run('gh pr review 2 --approve -b "ok"').code, 0);
    assert.match(run('gh pr view 2').out, /author:\tstudent/);
    assert.equal(run('exit').code, 0);
    assert.equal(run('whoami').out, 'student\n');
    assert.match(run('gh pr merge 2 --squash').err, /Squashed and merged/);
    assert.match(run('gh issue view 1').out, /state:\tCLOSED/);
});

test('su: errors and sudo su', () => {
    const {run} = make(scenario());
    assert.match(run('su nobody2').err, /does not exist/);
    assert.match(run('su').err, /Authentication failure/);
    run('sudo useradd -m ana');
    assert.equal(run('su - ana -c "pwd"').out, '/home/ana\n');
    assert.equal(run('su -c whoami ana').out, 'ana\n');
    assert.equal(run('whoami').out, 'student\n');
    run('sudo su');
    assert.equal(run('whoami').out, 'root\n');
    assert.equal(run('su ana').code, 0);
    assert.equal(run('exit').code, 0);
    assert.equal(run('exit').code, 0);
    assert.equal(run('whoami').out, 'student\n');
});

test('an account that cannot see the repository does not make the shell forget it', () => {
    const {run} = make(scenario());
    run('sudo useradd -m ana');
    run('cd proj');
    run('su ana');
    assert.match(run('git status').err, /not a git repository/);
    run('exit');
    assert.match(run('git status').out, /On branch main/);
});
