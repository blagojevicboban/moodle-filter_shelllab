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
 * Phase 1 interface logic without a browser: presets, the checklist, ANSI colours and Tab completion.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildShell, normalise} from '../../amd/src/config-lazy.js';
import {buildSnapshot} from '../../amd/src/snapshot-lazy.js';
import {grade} from '../../amd/src/grader-lazy.js';
import {PRESETS, PRESET_IDS} from '../../amd/src/presets-lazy.js';
import {checklist, describe} from '../../amd/src/checklist-lazy.js';
import {parseAnsi, stripAnsi} from '../../amd/src/ui/ansi-lazy.js';
import {complete} from '../../amd/src/ui/complete-lazy.js';
import {layoutGraph} from '../../amd/src/ui/git_graph-lazy.js';

const T = (key) => key;

/** A model solution of every preset; the second list are lines typed into nano (path, content). */
const SOLUTIONS = {
    'first-steps': ['mkdir projects', 'touch projects/notes.txt'],
    'navigate': ['cd /var/log', 'ls'],
    'organize': ['mkdir images texts', 'mv inbox/*.jpg inbox/*.png images/', 'mv inbox/*.txt texts/'],
    'backup-copy': ['cp -r site site.bak'],
    'cleanup': ['find work -name "*.tmp" -delete'],
    'make-executable': ['chmod 700 deploy.sh'],
    'shared-folder': ['chmod 750 shared', 'chmod 640 shared/*.txt'],
    'shared-folder-acl': ['setfacl -m u:ana:rwx,u:intern:rx /srv/shared', 'setfacl -m u:ana:rw,u:intern:r report.txt',
        'setfacl -d -m u:ana:rwx,u:intern:rx /srv/shared', 'chmod 3770 /srv/shared', 'touch minutes.txt'],
    'symlink': ['ln -s releases/v2 current'],
    'write-file': ['echo "Hello, Linux!" > hello.txt'],
    'append-log': ['echo "backup done" >> log.txt'],
    'grep-errors': ['grep ERROR app.log > errors.txt'],
    'count-lines': ['wc -l < names.txt > count.txt'],
    'sort-unique': ['sort -u visitors.txt > unique.txt'],
    'top-visitor': ["cut -d' ' -f1 access.log | sort | uniq -c | sort -rn | head -n 1 > top.txt"],
    'cut-column': ['tail -n +2 people.csv | cut -d, -f3 > emails.txt'],
    'sed-config': ["sed -i 's/debug=true/debug=false/' app.ini"],
    'awk-total': ["awk '{ s += $2 } END { print s }' sales.txt > total.txt"],
    'find-logs': ['find srv -name "*.log" > logs.txt'],
    'script-greet': ["printf '#!/bin/bash\\necho \"Hello, $1\"\\n' > greet.sh", 'chmod 755 greet.sh', './greet.sh Ana'],
    'script-backup': ['mkdir backup', "echo 'for f in docs/*.txt; do cp \"$f\" backup/; done' > backup.sh", 'bash backup.sh'],
    'users-groups': ['sudo groupadd devs', 'sudo useradd -m ana', 'sudo usermod -aG devs ana'],
    'archive': ['tar czf project.tar.gz project'],
    'number-systems': ['echo "obase=2; 202" | bc > bin.txt', 'echo "obase=16; 202" | bc > hex.txt',
        'echo "ibase=16; BEEF" | bc > dec.txt'],
    'acl-project': ['setfacl -m u:ana:rwx,u:bob:rx /srv/project', 'setfacl -m u:ana:rw,u:bob:r /srv/project/spec.txt',
        'setfacl -d -m u:ana:rwx /srv/project', 'touch /srv/project/plan.txt'],
    'user-quota': ['sudo setquota -u ana 10M 12M 100 120 -a', 'sudo setquota -t 259200 259200 -a',
        'sudo repquota -a > report.txt'],
    'hash-verify': ['cd downloads', 'sha256sum -c SHA256SUMS > ~/check.txt || true', 'rm data.csv'],
    'base64-codec': ['base64 -d message.b64 > message.txt', 'base64 note.txt > note.b64'],
    'gpg-sign-pair': ["gpg --batch --passphrase '' --quick-gen-key 'Student <student@lab.local>'",
        'gpg --armor --export student > mykey.asc', 'gpg --armor --detach-sign report.txt', 'gpg --import colleague.asc',
        'gpg --verify order-a.txt.asc order-a.txt', 'gpg --verify order-b.txt.asc order-b.txt || true',
        'echo order-a.txt > genuine.txt'],
    'openssl-encrypt': ['openssl enc -d -aes-256-cbc -pbkdf2 -a -k lab2026 -in secret.txt.enc -out secret.txt',
        'openssl enc -aes-256-cbc -pbkdf2 -a -k mine -in note.txt -out note.txt.enc'],
    'openssl-self-signed': ['mkdir tls && cd tls',
        'openssl req -x509 -newkey rsa:2048 -nodes -keyout server.key -out server.crt -days 365 -subj "/CN=lab01"',
        'openssl x509 -in server.crt -noout -subject > info.txt'],
    'openssl-tls-check': [
        'openssl s_client -connect localhost:443 < /dev/null 2>/dev/null | openssl x509 -noout -subject > old.txt',
        'sudo openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/nginx/ssl/server.key -out /etc/nginx/ssl/server.crt ' +
            '-days 365 -subj "/CN=lab01"',
        'sudo systemctl reload nginx',
        'openssl s_client -connect localhost:443 -CAfile /etc/nginx/ssl/server.crt < /dev/null > check.txt 2>&1'],
    'service-manage': ['sudo journalctl -u nginx', "sudo sed -i 's/listen 80$/listen 80;/' /etc/nginx/nginx.conf",
        'sudo systemctl enable --now nginx', 'sudo systemctl enable --now ssh'],
    'backup-restore': ['rsync -a backup/report.txt project/', "rsync -a --exclude='*.tmp' project/ mirror"],
    'disk-partition': ["printf 'n\n\n\n\n+500M\nn\n\n\n\n+1G\nw\n' | sudo fdisk /dev/sdb",
        'sudo mkfs.ext4 -L data /dev/sdb1'],
    'mount-fstab': ['sudo mkdir -p /mnt/backup', 'echo "LABEL=backup /mnt/backup ext4 defaults 0 2" | sudo tee -a /etc/fstab',
        'sudo mount -a', 'sudo cp report.txt /mnt/backup/'],
    'swap-partition': ["printf 'n\n\n\n\n+512M\nt\nswap\nw\n' | sudo fdisk /dev/sdb", 'sudo mkswap -L swap1 /dev/sdb1',
        'echo "LABEL=swap1 none swap sw 0 0" | sudo tee -a /etc/fstab', 'sudo swapon -a', 'free -h'],
    'logical-partitions': ["printf 'n\n\n\n\n+500M\nn\ne\n\n\n\nn\n\n+300M\nn\n\n+200M\nw\n' | sudo fdisk /dev/sdb",
        'sudo mkfs.ext4 -L projects /dev/sdb5'],
    'gpt-partition': ["printf 'g\nn\n\n\n+1G\nn\n\n\n+512M\nt\n2\nswap\nw\n' | sudo fdisk /dev/sdb",
        'sudo mkfs.ext4 -L data /dev/sdb1', 'sudo mkswap /dev/sdb2', 'lsblk -f'],
    'package-install': ['sudo apt update', 'sudo apt install -y tree cowsay', 'sudo apt remove -y rsync',
        'tree project > structure.txt'],
    'cron-backup': ['echo "* * * * * date >> heartbeat.log" > jobs', 'echo "30 2 * * * tar -czf data.tar.gz data" >> jobs',
        'crontab jobs', 'crontab -l'],
    'tar-incremental': ['tar -g project.snar -cf full.tar project', 'echo done > project/report.txt',
        'tar -g project.snar -cf inc.tar project', 'tar -tf inc.tar > changes.txt'],
    'least-privilege': ['find /srv/app -perm -4000', 'sudo chmod 755 /srv/app/backup.sh /srv/app/report',
        'sudo chmod 600 /srv/app/db.conf'],
    'sudo-least-privilege': ['sudo -l -U ana',
        "echo 'ana ALL=(root) NOPASSWD: /usr/bin/systemctl restart nginx, /usr/bin/systemctl status nginx' | sudo tee /etc/sudoers.d/ana",
        'sudo visudo -c'],
    'privesc-find-fix': ['sudo find / -perm -4000 -type f', 'sudo rm /usr/local/bin/helper', 'sudo chmod 755 /opt/maint/cleanup.sh',
        "echo 'backup ALL=(root) NOPASSWD: /opt/maint/backup.sh' | sudo tee /etc/sudoers.d/backup"],
    'git-first-repo': ['git init', 'echo "# Project" > README.md', 'git add README.md', 'git commit -m "Initial"',
        'git tag -a v1.0 -m "First release"'],
    'git-branch': ['git switch -c feature', 'echo hi > feature.txt', 'git add feature.txt', 'git commit -m "Feature"',
        'git switch main'],
    'git-merge-ff': ['git merge hotfix', 'git branch -d hotfix'],
    'git-merge-conflict': ['git merge feature || true', 'echo "port=9090" > config.txt', 'git add config.txt',
        'git commit -m "Resolve conflict"'],
    'git-rebase': ['git rebase main'],
    'git-undo': ['git revert --no-edit HEAD'],
    'git-stash': ['git stash', 'echo fix > hotfix.txt', 'git add hotfix.txt', 'git commit -m "Hotfix"', 'git stash pop'],
    'git-team': ['git pull', 'echo mine > mine.txt', 'git add mine.txt', 'git commit -m "My work"', 'git push'],
    'git-ignore': ["printf 'build/\\n*.log\\n.env\\n' > .gitignore", 'git add .', 'git commit -m "Add .gitignore"'],
    'git-untrack': ['git rm --cached .env', 'echo .env > .gitignore', 'git add .gitignore',
        'git commit -m "Stop tracking .env"'],
    'git-semver': ['git tag -a v1.0.0-rc.1 -m "Release candidate 1"', 'echo stable > app.txt', 'git commit -am "Fix"',
        'git tag -a v1.0.0 -m "First stable release"', 'git describe'],
    'gh-issue-fix': ['git switch -c fix-currency', 'echo "EUR 10" > price.txt', 'git commit -am "Use EUR in the price. Fixes #1"',
        'git push -u origin fix-currency', 'gh pr create --title "Use EUR" --body "Fixes #1"', 'gh pr merge 2 --squash'],
    'gh-actions-test': ['mkdir -p .github/workflows',
        "printf 'name: Tests\non:\n  push:\n    branches: [main]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n" +
        "      - uses: actions/checkout@v4\n      - run: bash test.sh\n' > .github/workflows/test.yml",
        'git add .', 'git commit -m "Add the test workflow"', 'git push', 'gh run view --log', "echo 'echo $(($1 + $2))' > calc.sh",
        'git commit -am "Fix calc"', 'git push', 'gh run list'],
    'gh-protected-main': ['echo v2 > index.txt', 'git commit -am "Update index"', 'git push || true', 'git switch -c update',
        'git push -u origin update', 'gh pr create -t "Update index" -b ""', 'gh pr merge 1', 'git switch main', 'git pull'],
    'team-conflict': ['gh pr review 1 --approve || true', 'gh pr merge 1', 'git switch my-greeting', 'git push -u origin my-greeting',
        'gh pr create -t "Greet the class" -b ""', 'gh pr merge 2 || true', 'git fetch', 'git merge origin/main || true',
        'echo "Hello, everyone" > greeting.txt', 'git add greeting.txt', 'git commit -m "Resolve the greeting conflict"', 'git push',
        'gh pr merge 2'],
    'gh-two-accounts': ['git switch -c update', 'echo v2 > notes.txt', 'git commit -am "Update notes"', 'git push -u origin update',
        'gh pr create -t "Update notes" -b ""', 'su ana', 'gh pr review 1 --approve', 'exit', 'gh pr merge 1', 'git switch main', 'git pull'],
};

test('presets: every preset has a solution, strings in all languages, and is not solved at the start', () => {
    assert.deepEqual(Object.keys(SOLUTIONS).sort(), PRESET_IDS.slice().sort());
    for (const lang of ['en', 'sr_lt', 'sr_cr']) {
        const text = fs.readFileSync(`lang/${lang}/filter_shelllab.php`, 'utf8');
        for (const id of PRESET_IDS) {
            assert.ok(text.includes(`$string['preset_${id}_title']`), `${lang} preset_${id}_title`);
            assert.ok(text.includes(`$string['preset_${id}_task']`), `${lang} preset_${id}_task`);
        }
    }
    for (const id of PRESET_IDS) {
        const cfg = normalise({preset: id});
        assert.equal(cfg.preset, id);
        assert.ok(grade(buildSnapshot(buildShell(cfg)), cfg.assertions).fraction < 1, id);
    }
});

for (const id of PRESET_IDS) {
    test(`preset ${id}: the model solution passes every check`, () => {
        const cfg = normalise({schema: 'shelllab-v1', preset: id});
        const sh = buildShell(cfg, {tty: true, interactive: true});
        for (const line of SOLUTIONS[id]) {
            const r = sh.run(line);
            assert.equal(r.code, 0, `${line}: ${r.err}`);
        }
        const result = grade(buildSnapshot(sh), cfg.assertions);
        const failed = result.results.filter((r) => !r.passed).map((r) => JSON.stringify(cfg.assertions[r.index]));
        assert.deepEqual(failed, []);
    });
}

test('presets: normalise applies a preset once and keeps own files and checks', () => {
    const cfg = normalise({preset: 'write-file', files: {'/home/student/x': 'y'}, assertions: [{type: 'file_exists', path: '/x'}]});
    assert.equal(cfg.assertions.length, PRESETS['write-file'].assertions.length + 1);
    assert.equal(normalise(cfg).assertions.length, cfg.assertions.length);
    assert.equal(normalise({preset: 'nope'}).preset, null);
    assert.equal(normalise({preset: 'nope'}).assertions.length, 0);
});

test('checklist: labels, status and the summary', () => {
    const cfg = normalise({preset: 'first-steps'});
    const sh = buildShell(cfg);
    sh.run('mkdir projects');
    const c = checklist(buildSnapshot(sh), cfg.assertions, T);
    assert.deepEqual(c.items.map((i) => [i.passed, i.status, i.label]), [
        [true, 'checkpassed', 'check_dir_exists: /home/student/projects'],
        [false, 'checkfailed', 'check_file_exists: /home/student/projects/notes.txt'],
    ]);
    assert.equal(c.passed, 1);
    assert.equal(c.done, false);
    assert.equal(describe({type: 'max_commands', max: 3}, T), 'check_max_commands: 3');
    assert.equal(describe({type: 'unknown'}, T), 'unknown');
    const own = checklist(buildSnapshot(sh), [{type: 'dir_exists', path: '/home/student/projects', label: 'Folder made'}], T);
    assert.equal(own.items[0].label, 'Folder made');
    assert.equal(own.done, true);
});

test('ansi: colours, bold, reset and the erase sequence of grep', () => {
    const state = {bold: false, fg: null, bg: null};
    const segs = parseAnsi('a\x1b[01;31m\x1b[Kred\x1b[m\x1b[K b\x1b[1;34mdir\x1b[0m', state);
    assert.deepEqual(segs.map((s) => [s.text, s.cls]), [
        ['a', ''], ['red', 'shelllab-bold shelllab-fg1'], [' b', ''], ['dir', 'shelllab-bold shelllab-fg4'],
    ]);
    assert.equal(stripAnsi('\x1b[01;34mx\x1b[0m'), 'x');
    // The state carries over between writes.
    const s2 = {bold: false, fg: null, bg: null};
    parseAnsi('\x1b[32m', s2);
    assert.equal(parseAnsi('ok', s2)[0].cls, 'shelllab-fg2');
});

test('complete: commands, paths, home and variables', () => {
    const sh = buildShell(normalise({files: {'/home/student/notes.txt': 'x', '/home/student/notebook/a': 'y'}}));
    const c1 = complete(sh, 'mkd', 3);
    assert.equal(c1.text, 'mkdir ');
    const c2 = complete(sh, 'cat note', 8);
    assert.equal(c2.text, 'note');
    assert.deepEqual(c2.candidates.slice().sort(), ['notebook/', 'notes.txt']);
    assert.equal(complete(sh, 'cat notes', 9).text, 'notes.txt ');
    assert.equal(complete(sh, 'ls ~/noteb', 10).text, '~/notebook/');
    assert.equal(complete(sh, 'echo $HOM', 9).text, '$HOME ');
    assert.deepEqual(complete(sh, 'echo $HO', 8).candidates, ['HOME', 'HOSTNAME']);
});

test('git graph layout: lanes, merge edges, HEAD, branch, tag and remote badges', () => {
    const cfg = normalise({preset: 'git-team'});
    const sh = buildShell(cfg);
    sh.run('git pull');
    sh.run('git switch -c feat');
    sh.run('echo f > f.txt; git add f.txt; git commit -m "feat"');
    sh.run('git switch main');
    sh.run('echo m > m.txt; git add m.txt; git commit -m "main2"');
    sh.run('git merge --no-edit feat');
    sh.run('git tag -a v1 -m "rel"');
    const repo = sh.repos.get('/home/student/repo');
    const g = layoutGraph(repo);
    assert.ok(g.nodes.length >= 5);
    assert.ok(g.cols >= 2);
    assert.equal(g.nodes[0].isHead, true);
    assert.ok(g.nodes[0].badges.some((b) => b.kind === 'head' && b.label === 'HEAD -> main'));
    assert.ok(g.nodes[0].badges.some((b) => b.kind === 'tag' && b.label === 'v1'));
    assert.ok(g.nodes.some((n) => n.badges.some((b) => b.kind === 'remote' && b.label === 'origin/main')));
    assert.ok(g.edges.some((e) => e.fromCol !== e.toCol));
});
