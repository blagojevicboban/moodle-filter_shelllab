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
 * (devtools/shelllab-fixtures.mjs writes moodle-qtype_shelllab/tests/fixtures/grading.json from them).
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

export const FIXTURES = [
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
];
