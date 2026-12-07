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
 * Scenarios, student commands and checks for the grading fixtures shared by the JS grader and the PHP verifier
 * (tests/fixtures/write-grading-json.mjs writes moodle-qtype_shelllab/tests/fixtures/grading.json from them).
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const LOGS = {
    schema: 'shelllab-v1',
    mode: 'linux',
    files: {
        '/home/student/logs/access.log': {content: '200 /index.html\n404 /missing\n500 /api/err\n404 /old\n', mode: '0644'},
    },
    assertions: [
        {type: 'file_exists', path: '/home/student/errors.txt', weight: 20},
        {type: 'file_content_equals', path: '/home/student/errors.txt', expected: '404 /missing\n404 /old\n', weight: 50},
        {type: 'file_mode', path: '/home/student/errors.txt', expected: '0600', weight: 30},
        {type: 'command_used', command: 'grep', weight: 0},
    ],
};

const GIT = {
    schema: 'shelllab-v1',
    mode: 'git',
    cwd: '/home/student/projekat',
    git: {
        path: '/home/student/projekat',
        history: [
            {commit: 'Prvi commit', files: {'README.md': '# Projekat\n'}},
            {branch: 'feature'},
            {switch: 'feature'},
            {commit: 'Dodata funkcija', files: {'app.sh': 'echo zdravo\n'}},
            {switch: 'main'},
        ],
    },
    assertions: [
        {type: 'git_merged_into', branch: 'feature', into: 'main', weight: 40},
        {type: 'git_head_branch', branch: 'main', weight: 10},
        {type: 'git_file_tracked', file: 'app.sh', weight: 20},
        {type: 'git_clean_working_tree', weight: 20},
        {type: 'git_branch_exists', branch: 'feature', weight: 10},
    ],
};

const CONFLICT = {
    schema: 'shelllab-v1',
    mode: 'git',
    cwd: '/home/student/repo',
    git: {
        path: '/home/student/repo',
        history: [
            {commit: 'base', files: {'pozdrav.txt': 'zdravo\n'}},
            {branch: 'en'},
            {commit: 'srpski', files: {'pozdrav.txt': 'zdravo svete\n'}},
            {switch: 'en'},
            {commit: 'engleski', files: {'pozdrav.txt': 'hello world\n'}},
            {switch: 'main'},
        ],
    },
    assertions: [
        {type: 'git_merged_into', branch: 'en', into: 'main', weight: 1},
        {type: 'git_commit_count', branch: 'main', expected: 4, weight: 1},
        {type: 'file_content_regex', path: '/home/student/repo/pozdrav.txt', pattern: '^zdravo svete / hello world$', weight: 1},
        {type: 'git_clean_working_tree', weight: 1},
    ],
};

const TEAM = {
    schema: 'shelllab-v1',
    mode: 'git',
    cwd: '/home/student/repo',
    git: {
        path: '/home/student/repo',
        history: [{commit: 'Shared base', files: {'team.txt': 'base\n'}}],
        remote: {
            name: 'origin',
            path: '/srv/git/team.git',
            ahead: [{commit: 'Teammate', files: {'notes.txt': 'hi\n'}}],
        },
    },
    assertions: [
        {type: 'git_file_tracked', branch: 'main', file: 'notes.txt', weight: 1},
        {type: 'git_file_tracked', branch: 'main', file: 'mine.txt', weight: 1},
        {type: 'git_remote_synced', remote: 'origin', branch: 'main', weight: 2},
        {type: 'git_tag_exists', tag: 'v1.0', weight: 1},
        {type: 'git_clean_working_tree', weight: 1},
    ],
};

const GH_WORKFLOW = 'name: CI\non:\n  push:\n    branches: [main]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: bash test.sh\n';

const GH = {
    schema: 'shelllab-v1',
    mode: 'git',
    cwd: '/home/student/proj',
    git: {
        path: '/home/student/proj',
        history: [{commit: 'Start', files: {'app.txt': 'v1\n', 'test.sh': 'test -s app.txt\n', '.github/workflows/ci.yml': GH_WORKFLOW}}],
        remote: {
            name: 'origin',
            path: '/srv/git/proj.git',
            hub: {protected: ['main'], issues: [{title: 'Update the app', author: 'teacher'}]},
        },
    },
    assertions: [
        {type: 'gh_issue', number: 1, state: 'closed', weight: 1},
        {type: 'gh_issue', title: 'update the', state: 'open', weight: 1},
        {type: 'gh_pr', title: 'Update', state: 'merged', base: 'main', weight: 1},
        {type: 'gh_pr', head: 'update', method: 'squash', weight: 1},
        {type: 'gh_pr', number: 7, weight: 1},
        {type: 'gh_run', workflow: 'CI', branch: 'main', weight: 1},
        {type: 'gh_run', workflow: 'ci.yml', event: 'push', conclusion: 'failure', weight: 1},
        {type: 'file_yaml', path: '/home/student/proj/.github/workflows/ci.yml', key: 'jobs.test.steps.1.run', value: 'bash test.sh',
            weight: 1},
        {type: 'file_yaml', path: '/home/student/proj/.github/workflows/ci.yml', key: 'on.push.branches.0', value: 'main', weight: 1},
        {type: 'file_yaml', path: '/home/student/proj/.github/workflows/ci.yml', key: 'jobs.test', weight: 1},
        {type: 'file_yaml', path: '/home/student/proj/.github/workflows/ci.yml', key: 'jobs.build', weight: 1},
        {type: 'file_yaml', path: '/home/student/proj/app.txt', key: 'v1', weight: 1},
        {type: 'gh_pr', head: 'update', reviewer: 'ana', weight: 1},
    ],
};

const IGNORE = {
    schema: 'shelllab-v1',
    mode: 'git',
    cwd: '/home/student/app',
    git: {
        path: '/home/student/app',
        history: [
            {commit: 'Initial commit', files: {'app.js': 'run();\n'}},
            {worktree: {'.env': 'KEY=1\n', 'debug.log': 'x\n', 'build/out.js': 'run()\n', 'src/logs/today.log': 'y\n'}},
        ],
    },
    assertions: [
        {type: 'git_file_not_tracked', file: '.env', weight: 1},
        {type: 'git_file_tracked', file: '.gitignore', weight: 1},
        {type: 'git_clean_working_tree', weight: 2},
    ],
};

const UNTRACK = {
    schema: 'shelllab-v1',
    mode: 'git',
    cwd: '/home/student/app',
    git: {
        path: '/home/student/app',
        history: [{commit: 'Initial commit', files: {'app.js': 'run();\n', '.env': 'KEY=1\n'}}],
    },
    assertions: [
        {type: 'git_file_not_tracked', branch: 'main', file: '.env', weight: 1},
        {type: 'file_exists', path: '/home/student/app/.env', weight: 1},
        {type: 'git_clean_working_tree', weight: 1},
        {type: 'git_file_not_tracked', branch: 'nope', file: '.env', weight: 1},
    ],
};

const QUOTA = {
    schema: 'shelllab-v1',
    mode: 'linux',
    files: {
        '/home/ana': {type: 'dir', owner: 'ana', mode: '0750'},
    },
    assertions: [
        {type: 'quota_limits', user: 'ana', expected: '10M 12M 100 120', weight: 2},
        {type: 'quota_limits', user: 'ana', expected: '10240 12288 100 120', weight: 1},
        {type: 'quota_limits', group: 'ana', expected: '0 0 0 0', weight: 1},
        {type: 'quota_limits', user: 'ana', expected: '10M 12M 100', weight: 1},
        {type: 'quota_limits', user: 'ana', expected: '10m 12M 100 120', weight: 1},
    ],
};

const SERVICES = {
    schema: 'shelllab-v1',
    mode: 'linux',
    preset: 'service-manage',
    assertions: [
        {type: 'service_state', service: 'cron', expected: 'active enabled'},
        {type: 'service_state', service: 'nginx.service', expected: 'failed'},
        {type: 'service_state', service: 'ssh', expected: 'inactive disabled'},
        {type: 'service_state', service: 'nosuch', expected: 'inactive'},
        {type: 'service_state', service: 'ssh', expected: ''},
    ],
};

const ACL = {
    schema: 'shelllab-v1',
    mode: 'linux',
    cwd: '/srv/project',
    files: {
        '/home/ana': {type: 'dir', owner: 'ana', mode: '0750'},
        '/home/bob': {type: 'dir', owner: 'bob', mode: '0750'},
        '/srv/project': {type: 'dir', mode: '0750'},
        '/srv/project/spec.txt': {content: 'spec\n', mode: '0640'},
    },
    assertions: [
        {type: 'file_acl', path: '/srv/project', expected: 'u:ana:rwx,u:bob:rx', weight: 1},
        {type: 'file_acl', path: '/srv/project', expected: 'default:user:ana:rwx', weight: 1},
        {type: 'file_acl', path: '/srv/project/spec.txt', expected: 'user:ana:rw-', weight: 1},
        {type: 'file_acl', path: '/srv/project/spec.txt', expected: 'mask::rw-', weight: 1},
        {type: 'file_acl', path: '/srv/project/plan.txt', expected: 'user:ana:rwx', weight: 1},
    ],
};

const DISKS = {
    schema: 'shelllab-v1',
    assertions: [
        {type: 'disk_partition', device: '/dev/sdb1', expected: '500M'},
        {type: 'disk_partition', device: '/dev/sdb1', expected: 'ext4 label=data'},
        {type: 'mounted', path: '/mnt/data/', device: '/dev/sdb1'},
        {type: 'mounted', path: '/media'},
        {type: 'disk_partition', device: '/dev/sdb2', expected: 'unformatted'},
    ],
};

const PACKAGES = {
    schema: 'shelllab-v1',
    packages: {removed: ['tree'], updated: false},
    assertions: [
        {type: 'package_state', package: 'tree', expected: 'installed'},
        {type: 'package_state', package: 'cowsay', expected: 'installed'},
        {type: 'package_state', package: 'rsync', expected: 'removed'},
        {type: 'package_state', package: 'rsync', expected: 'gone'},
    ],
};

const CRON = {
    schema: 'shelllab-v1',
    assertions: [
        {type: 'file_content_regex', path: '/var/spool/cron/crontabs/student', pattern: 'ticks'},
        {type: 'file_content_regex', path: '/home/student/ticks', pattern: '^tick\\ntick'},
        {type: 'service_state', service: 'cron', expected: 'active'},
    ],
};

const SUDO = {
    schema: 'shelllab-v1',
    mode: 'linux',
    files: {
        '/home/ana': {type: 'dir', owner: 'ana'},
        '/etc/sudoers.d/ana': {content: 'ana ALL=(ALL:ALL) NOPASSWD: ALL\n', owner: 'root', mode: '0440'},
    },
    assertions: [
        {type: 'sudo_allowed', user: 'ana', command: '/usr/bin/systemctl restart nginx', weight: 1},
        {type: 'sudo_allowed', user: 'ana', command: '/usr/bin/systemctl stop ssh', expected: false, weight: 1},
        {type: 'sudo_allowed', user: 'ana', command: '/usr/bin/cat /etc/shadow', expected: false, weight: 1},
        {type: 'sudo_allowed', user: 'ana', command: '/bin/ls /srv/a,b', weight: 1},
        {type: 'sudo_allowed', user: 'ana', command: '/usr/bin/id', runas: 'student', weight: 1},
        {type: 'sudo_allowed', user: 'student', command: '/usr/bin/id', weight: 1},
        {type: 'sudo_allowed', user: 'nobody-here', command: '/usr/bin/id', weight: 1},
    ],
};

const sudoRules = (text) => `echo '${text}' | sudo tee /etc/sudoers.d/ana`;

export const FIXTURES = [
    {name: 'cron-running', scenario: CRON, commands: ['echo "* * * * * echo tick >> ticks" | crontab -', 'pwd', 'pwd']},
    {name: 'cron-stopped', scenario: CRON,
        commands: ['sudo systemctl stop cron', 'echo "* * * * * echo tick >> ticks" | crontab -', 'pwd', 'pwd']},
    {name: 'packages-correct', scenario: PACKAGES,
        commands: ['sudo apt update', 'sudo apt install -y tree cowsay', 'sudo apt remove rsync', 'y']},
    {name: 'packages-no-update', scenario: PACKAGES, commands: ['sudo apt install -y tree', 'sudo apt remove rsync', 'n']},
    {name: 'packages-untouched', scenario: PACKAGES, commands: ['dpkg -l']},
    {name: 'logs-correct', scenario: LOGS,
        commands: ['grep 404 logs/access.log > errors.txt', 'chmod 600 errors.txt']},
    {name: 'logs-wrong-mode', scenario: LOGS, commands: ['grep 404 logs/access.log > errors.txt']},
    {name: 'logs-wrong-content', scenario: LOGS, commands: ['grep -v 200 logs/access.log > errors.txt', 'chmod 600 errors.txt']},
    {name: 'logs-nothing', scenario: LOGS, commands: []},
    {name: 'git-merged', scenario: GIT, commands: ['git merge --no-edit feature']},
    {name: 'git-not-merged', scenario: GIT, commands: ['git log --oneline --all']},
    {name: 'git-merged-dirty', scenario: GIT, commands: ['git merge feature', 'echo tmp > notes.txt']},
    {name: 'git-merged-on-feature', scenario: GIT, commands: ['git switch feature', 'git merge main']},
    {name: 'conflict-resolved', scenario: CONFLICT,
        commands: ['git merge en', 'echo "zdravo svete / hello world" > pozdrav.txt', 'git add pozdrav.txt',
            'git commit -m "Spojeno"']},
    {name: 'conflict-unresolved', scenario: CONFLICT, commands: ['git merge en']},
    {name: 'conflict-markers-committed', scenario: CONFLICT,
        commands: ['git merge en', 'git add .', 'git commit -m "Spojeno"']},
    {name: 'remote-synced-and-tagged', scenario: TEAM,
        commands: ['git pull', 'echo mine > mine.txt', 'git add mine.txt', 'git commit -m "My work"',
            'git tag -a v1.0 -m "Release 1"', 'git push']},
    {name: 'remote-not-pushed', scenario: TEAM,
        commands: ['git pull', 'echo mine > mine.txt', 'git add mine.txt', 'git commit -m "My work"']},
    {name: 'ignore-correct', scenario: IGNORE,
        commands: ["printf 'build/\\n*.log\\n.env\\n' > .gitignore", 'git add .', 'git commit -m "Ignore"']},
    {name: 'ignore-missing-rule', scenario: IGNORE,
        commands: ["printf 'build/\\n.env\\n' > .gitignore", 'git add .gitignore', 'git commit -m "Ignore"']},
    {name: 'ignore-negated', scenario: IGNORE,
        commands: ["printf '*.log\\n!keep.log\\nbuild/\\n.env\\n' > .gitignore", 'echo k > keep.log',
            'git add .gitignore', 'git commit -m "Ignore"']},
    {name: 'ignore-nested-and-anchored', scenario: IGNORE,
        commands: ["echo '*' > build/.gitignore", "printf '/*.log\\nsrc/**/*.log\\n/.env\\n' > .gitignore",
            'git add .gitignore', 'git commit -m "Ignore"']},
    {name: 'ignore-exclude-and-global', scenario: IGNORE,
        commands: ['echo .env >> .git/info/exclude', "printf 'build/\\n*.log\\n' > ~/.ignore-global",
            'git config core.excludesFile ~/.ignore-global', 'touch .gitignore', 'git add .gitignore',
            'git commit -m "Ignore"']},
    {name: 'ignore-env-forced', scenario: IGNORE,
        commands: ["printf 'build/\\n*.log\\n.env\\n' > .gitignore", 'git add -f .env', 'git add .gitignore',
            'git commit -m "Ignore"']},
    {name: 'ignore-tracked-changed', scenario: IGNORE,
        commands: ["printf 'build/\\n*.log\\n.env\\napp.js\\n' > .gitignore", 'git add .gitignore',
            'git commit -m "Ignore"', 'echo changed > app.js']},
    {name: 'untrack-correct', scenario: UNTRACK,
        commands: ['git rm --cached .env', 'echo .env > .gitignore', 'git add .gitignore', 'git commit -m "Untrack"']},
    {name: 'untrack-not-ignored', scenario: UNTRACK, commands: ['git rm --cached .env', 'git commit -m "Untrack"']},
    {name: 'untrack-deleted', scenario: UNTRACK, commands: ['git rm .env', 'git commit -m "Remove"']},
    {name: 'quota-correct', scenario: QUOTA, commands: ['sudo setquota -u ana 10M 12M 100 120 -a']},
    {name: 'quota-wrong-limit', scenario: QUOTA, commands: ['sudo setquota -u ana 10M 20M 100 120 -a']},
    {name: 'quota-group-and-removed', scenario: QUOTA,
        commands: ['sudo setquota -g ana 1 2 3 4 -a', 'sudo setquota -u ana 10M 12M 100 120 -a',
            'sudo setquota -u ana 0 0 0 0 -a']},
    {name: 'services-correct', scenario: SERVICES,
        commands: ['sudo journalctl -u nginx', "sudo sed -i 's/listen 80$/listen 80;/' /etc/nginx/nginx.conf",
            'sudo systemctl enable --now nginx', 'sudo systemctl enable --now ssh']},
    {name: 'services-untouched', scenario: SERVICES, commands: ['systemctl status nginx']},
    {name: 'services-started-not-enabled', scenario: SERVICES,
        commands: ["sudo sed -i 's/listen 80$/listen 80;/' /etc/nginx/nginx.conf", 'sudo systemctl start nginx',
            'sudo systemctl stop cron']},
    {name: 'disks-correct', scenario: DISKS,
        commands: ['sudo fdisk /dev/sdb', 'n', '', '', '', '+500M', 'w', 'sudo mkfs.ext4 -L data /dev/sdb1',
            'sudo mkdir -p /mnt/data', 'sudo mount /dev/sdb1 /mnt/data']},
    {name: 'disks-wrong-size-not-mounted', scenario: DISKS,
        commands: ["printf 'n\n\n\n\n+600M\nw\n' | sudo fdisk /dev/sdb", 'sudo mkfs.ext4 -L data /dev/sdb1']},
    {name: 'disks-vfat-elsewhere', scenario: DISKS,
        commands: ["printf 'n\n\n\n\n+500M\nw\n' | sudo fdisk /dev/sdb", 'sudo mkfs.vfat -n data /dev/sdb1',
            'sudo mkdir /media', 'sudo mount /dev/sdb1 /media']},
    {name: 'disks-untouched', scenario: DISKS, commands: ['lsblk']},
    {name: 'swap-correct', scenario: {preset: 'swap-partition'},
        commands: ["printf 'n\n\n\n\n+512M\nt\nswap\nw\n' | sudo fdisk /dev/sdb", 'sudo mkswap -L swap1 /dev/sdb1',
            'echo "LABEL=swap1 none swap sw 0 0" | sudo tee -a /etc/fstab', 'sudo swapon -a', 'free -h']},
    {name: 'swap-not-active', scenario: {preset: 'swap-partition'},
        commands: ["printf 'n\n\n\n\n+512M\nw\n' | sudo fdisk /dev/sdb", 'sudo mkswap -L swap1 /dev/sdb1', 'swapon --show']},
    {name: 'logical-correct', scenario: {preset: 'logical-partitions'},
        commands: ["printf 'n\n\n\n\n+500M\nn\ne\n\n\n\nn\n\n+300M\nn\n\n+200M\nw\n' | sudo fdisk /dev/sdb",
            'sudo mkfs.ext4 -L projects /dev/sdb5']},
    {name: 'logical-primaries-only', scenario: {preset: 'logical-partitions'},
        commands: ["printf 'n\n\n\n\n+500M\nn\n\n\n\n+300M\nw\n' | sudo fdisk /dev/sdb"]},
    {name: 'gpt-correct', scenario: {preset: 'gpt-partition'},
        commands: ["printf 'g\nn\n\n\n+1G\nn\n\n\n+512M\nt\n2\nswap\nw\n' | sudo fdisk /dev/sdb",
            'sudo mkfs.ext4 -L data /dev/sdb1', 'sudo mkswap /dev/sdb2', 'lsblk -f']},
    {name: 'gpt-wrong-table', scenario: {preset: 'gpt-partition'},
        commands: ["printf 'n\n\n\n\n+1G\nn\n\n\n\n+512M\nw\n' | sudo fdisk /dev/sdb", 'sudo mkfs.ext4 -L data /dev/sdb1',
            'sudo mkswap /dev/sdb2']},
    {name: 'acl-correct', scenario: ACL,
        commands: ['setfacl -m u:ana:rwx,u:bob:rx /srv/project', 'setfacl -m u:ana:rw,u:bob:r /srv/project/spec.txt',
            'setfacl -d -m u:ana:rwx /srv/project', 'touch /srv/project/plan.txt']},
    {name: 'acl-no-default', scenario: ACL,
        commands: ['setfacl -m u:ana:rwx,u:bob:rx /srv/project', 'setfacl -m u:ana:rw /srv/project/spec.txt',
            'touch /srv/project/plan.txt']},
    {name: 'acl-wrong-mask', scenario: ACL,
        commands: ['setfacl -m u:ana:rwx,u:bob:rx /srv/project', 'setfacl -d -m u:ana:rwx /srv/project',
            'setfacl -n -m u:ana:rw /srv/project/spec.txt', 'touch /srv/project/plan.txt']},
    {name: 'acl-removed', scenario: ACL,
        commands: ['setfacl -m u:ana:rwx,u:bob:rx /srv/project', 'setfacl -d -m u:ana:rwx /srv/project',
            'setfacl -m u:ana:rw /srv/project/spec.txt', 'setfacl -b /srv/project', 'touch /srv/project/plan.txt']},
    {name: 'sudo-untouched', scenario: SUDO, commands: ['sudo -l -U ana']},
    {name: 'sudo-restart-only', scenario: SUDO,
        commands: [sudoRules('ana ALL=(root) NOPASSWD: /usr/bin/systemctl restart nginx')]},
    {name: 'sudo-aliases-and-negation', scenario: SUDO,
        commands: [sudoRules('Cmnd_Alias WEB = /usr/bin/systemctl restart nginx, /bin/ls /srv/*\nUser_Alias OPS = ana\n' +
            'OPS ALL = (root, student) ALL, !/usr/bin/cat /etc/shadow, !WEB\nOPS lab01 = WEB')]},
    {name: 'sudo-group-runas-arguments', scenario: SUDO,
        commands: [sudoRules('%ana ALL = (student) /usr/bin/, (root) /usr/bin/systemctl * nginx, /bin/ls /srv/a\\,b')]},
    {name: 'sudo-continuation-and-error', scenario: SUDO,
        commands: [sudoRules('ana ALL = /usr/bin/systemctl restart nginx, \\\n  /bin/ls\nana ALL = (root cat')]},
    {name: 'sudo-world-writable-file', scenario: SUDO, commands: ['sudo chmod 666 /etc/sudoers.d/ana']},
    {name: 'sudo-removed', scenario: SUDO, commands: ['sudo rm /etc/sudoers.d/ana']},
    {name: 'gh-flow-done', scenario: GH, commands: ['git switch -c update', 'echo v2 > app.txt',
        'git commit -qam "Update app. Fixes #1"', 'git push -u origin update', 'gh pr create -t "Update app" -b "Fixes #1"',
        'gh pr merge 2 --squash']},
    {name: 'gh-reviewed-by-ana', scenario: GH, commands: ['sudo useradd -m ana', 'git switch -c update', 'echo v2 > app.txt',
        'git commit -qam "Update app. Fixes #1"', 'git push -u origin update', 'gh pr create -t "Update app" -b "Fixes #1"',
        'sudo chmod a+rx /home/student', 'su ana', 'gh pr review 2 --approve', 'exit', 'gh pr merge 2 --squash']},
    {name: 'gh-flow-untouched', scenario: GH, commands: ['ls']},
    {name: 'gh-protected-push', scenario: GH, commands: ['echo v2 > app.txt', 'git commit -qam "Direct"', 'git push origin main']},
];
