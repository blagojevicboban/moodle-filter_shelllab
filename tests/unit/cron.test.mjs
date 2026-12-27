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
 * Tests of crontab, the jobs of the cron service and incremental backups with tar.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildShell} from '../../amd/src/config-lazy.js';
import {isDue, parseCrontab, CRON_DIR} from '../../amd/src/engine/cron-lazy.js';

const shell = (files) => buildShell({schema: 'shelllab-v1', files}, {interactive: true, tty: true});
const at = (iso) => Date.parse(iso) / 1000;

test('schedules: steps, ranges, lists, names and the day rule', () => {
    const job = (line) => parseCrontab(`${line} true`).jobs[0];
    assert.ok(isDue(job('*/15 * * * *'), at('2026-01-01T10:45:00Z')));
    assert.ok(!isDue(job('*/15 * * * *'), at('2026-01-01T10:46:00Z')));
    assert.ok(isDue(job('30 2 * jan mon-fri'), at('2026-01-02T02:30:00Z')));
    assert.ok(!isDue(job('30 2 * jan mon-fri'), at('2026-01-03T02:30:00Z')));
    // Day of month or day of week when both are given.
    assert.ok(isDue(job('0 0 13 * 5'), at('2026-01-02T00:00:00Z')));
    assert.ok(isDue(job('0 0 13 * 5'), at('2026-01-13T00:00:00Z')));
    assert.ok(isDue(job('0 0 * * 7'), at('2026-01-04T00:00:00Z')));
    assert.ok(isDue(job('@daily'), at('2026-01-04T00:00:00Z')));
});

test('wrong crontabs are not installed', () => {
    const sh = shell();
    const r = sh.run('echo "61 * * * * true" | crontab -');
    assert.equal(r.err, '"-":1: bad minute\nerrors in crontab file, can\'t install.\n');
    assert.equal(sh.run('echo "* * * * *" | crontab -').code, 1);
    assert.equal(sh.run('crontab -l').err, 'no crontab for student\n');
});

test('jobs run once a minute as the user, in the home directory, while cron is active', () => {
    const sh = shell();
    sh.run('cd /tmp');
    sh.run('echo "* * * * * whoami >> who.txt; exit 3" | crontab -');
    const r = sh.run('false');
    assert.equal(r.code, 1);
    sh.run('echo $?');
    assert.equal(sh.run('cat ~/who.txt').out, 'student\nstudent\nstudent\n');
    assert.equal(sh.cwd, '/tmp');
    assert.match(sh.run('sudo journalctl -u cron').out, /CRON\[\d+\]: \(student\) CMD \(whoami >> who\.txt; exit 3\)/);
    sh.run('sudo systemctl stop cron');
    const before = sh.run('wc -l < ~/who.txt').out;
    assert.equal(sh.run('wc -l < ~/who.txt').out, before);
    sh.run('sudo systemctl start cron');
    sh.run('crontab -r');
    assert.equal(sh.run('crontab -l').code, 1);
});

test('crontab -e opens the editor and refuses a wrong table', () => {
    const sh = shell();
    const r = sh.run('crontab -e');
    assert.equal(r.err, 'no crontab for student - using an empty one\n');
    assert.equal(r.edit.path, `${CRON_DIR}/student`);
    assert.match(sh.saveEdit(r.edit.path, 'x * * * * true\n', r.edit.uid), /line 1: bad minute/);
    assert.equal(sh.saveEdit(r.edit.path, '* * * * * echo %first% > in.txt\n', r.edit.uid), null);
    sh.run('true');
    assert.match(sh.run('crontab -l').out, /echo %first%/);
});

test('/etc/crontab and /etc/cron.d run jobs as the named user', () => {
    const sh = shell();
    assert.match(sh.run('cat /etc/crontab').out, /^# \/etc\/crontab: system-wide crontab/);
    assert.equal(sh.run('echo x > /etc/cron.d/mine').code, 1);
    sh.run('echo "* * * * * root whoami >> /tmp/root.txt" | sudo tee /etc/cron.d/as-root');
    sh.run('echo "* * * * * student whoami >> /tmp/me.txt" | sudo tee -a /etc/crontab');
    sh.run('true');
    assert.match(sh.run('cat /tmp/root.txt').out, /^root\n/);
    assert.match(sh.run('cat /tmp/me.txt').out, /^student\n/);
    assert.match(sh.run('sudo journalctl -u cron').out, /CMD \(whoami >> \/tmp\/root\.txt\)/);
});

test('cron.d skips dotted names and files others may write, and reports wrong lines once', () => {
    const sh = shell();
    sh.run('echo "* * * * * root touch /tmp/dot" | sudo tee /etc/cron.d/job.sh');
    sh.run('echo "* * * * * root touch /tmp/open" | sudo tee /etc/cron.d/open');
    sh.run('sudo chmod 666 /etc/cron.d/open; sudo rm -f /tmp/open');
    sh.run('echo "* * * * * nobodyhere true" | sudo tee /etc/cron.d/ghost');
    sh.run('echo "99 * * * * root true" | sudo tee /etc/cron.d/wrong');
    sh.run('true');
    assert.equal(sh.run('ls /tmp/dot /tmp/open').code, 2);
    const journal = sh.run('sudo journalctl -u cron').out;
    assert.equal(journal.match(/unknown user nobodyhere in \/etc\/cron\.d\/ghost/g).length, 1);
    assert.equal(journal.match(/bad minute in \/etc\/cron\.d\/wrong, line 1/g).length, 1);
});

test('an endless job does not stop the terminal', () => {
    const sh = shell();
    sh.run('echo "* * * * * while true; do :; done" | crontab -');
    assert.equal(sh.run('echo alive').out, 'alive\n');
});

test('tar --listed-incremental stores the changes and restores deletions', () => {
    const sh = shell({'/home/student/p/a.txt': 'a\n', '/home/student/p/b.txt': 'b\n'});
    assert.equal(sh.run('tar -g p.snar -cf full.tar p').code, 0);
    sh.run('echo c > p/c.txt');
    sh.run('rm p/b.txt');
    sh.run('tar --listed-incremental=p.snar -cf inc.tar p');
    assert.equal(sh.run('tar -tf inc.tar').out, 'p/\np/c.txt\n');
    sh.run('mkdir out');
    sh.run('tar -xf full.tar -C out -g /dev/null');
    assert.equal(sh.run('ls -1 out/p').out, 'a.txt\nb.txt\n');
    sh.run('tar -xf inc.tar -C out -g /dev/null');
    assert.equal(sh.run('ls -1 out/p').out, 'a.txt\nc.txt\n');
    assert.match(sh.run('echo junk > bad; tar -g bad -cf x.tar p').err, /Bad incremental file format/);
});
