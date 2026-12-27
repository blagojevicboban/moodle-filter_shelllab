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
 * The simulated disks: partition tables, file systems and mounts. The messages follow util-linux 2.39 and e2fsprogs
 * 1.47; the devices are simulated, so there are no differential cases.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildShell, normalise} from '../../amd/src/config-lazy.js';
import {buildSnapshot} from '../../amd/src/snapshot-lazy.js';
import {humanSize, sizeSectors} from '../../amd/src/engine/disks-lazy.js';

const shell = (scenario = {}) => buildShell(normalise(scenario));
const DATA = {disks: {sdb: [{size: '500M', fstype: 'ext4', label: 'data'}]}};
const partitions = (sh) => buildSnapshot(sh).disks.filter((p) => p.device.startsWith('/dev/sdb'));

test('sizes', () => {
    assert.deepEqual([humanSize(524288000), humanSize(1622147072), humanSize(2147483648)], ['500M', '1.5G', '2G']);
    assert.deepEqual([sizeSectors('500M'), sizeSectors('1g'), sizeSectors('12'), sizeSectors('x')],
        [1024000, 2097152, null, null]);
});

test('a fresh machine has the system disk and an empty second disk', () => {
    const sh = shell();
    assert.equal(sh.run('lsblk').out, 'NAME   MAJ:MIN RM SIZE RO TYPE MOUNTPOINTS\nsda      8:0    0  20G  0 disk \n' +
        '└─sda1   8:1    0  20G  0 part /\nsdb      8:16   0   2G  0 disk \n');
    assert.equal(sh.run('ls /dev').out, 'null\nsda\nsda1\nsdb\n');
    assert.match(sh.run('cat /etc/fstab').out, /^UUID=[0-9a-f-]{36} \/ ext4 errors=remount-ro 0 1$/m);
    assert.match(sh.run('df /home').out, /\n\/dev\/sda1 +\d+ +\d+ +\d+ +\d+% \/\n$/);
    assert.equal(sh.run('fdisk /dev/sdb').err, 'fdisk: cannot open /dev/sdb: Permission denied\n');
    assert.deepEqual(partitions(sh), []);
});

test('fdisk reads its commands from a pipe and writes the table only with w', () => {
    const sh = shell();
    const quit = sh.run("printf 'n\\n\\n\\n\\n+500M\\nq\\n' | sudo fdisk /dev/sdb");
    assert.match(quit.out, /Created a new partition 1 of type 'Linux' and of size 500 MiB\.\n/);
    assert.deepEqual(partitions(sh), []);
    const done = sh.run("printf 'n\\np\\n1\\n\\n+500M\\nn\\n\\n\\n\\n\\nw\\n' | sudo fdisk /dev/sdb");
    assert.equal(done.code, 0);
    assert.match(done.out, /of size 1\.5 GiB\.\n\nCommand \(m for help\): The partition table has been altered\.\n/);
    assert.deepEqual(partitions(sh).map((p) => [p.device, p.sectors, p.fstype]),
        [['/dev/sdb1', 1024000, ''], ['/dev/sdb2', 3168256, '']]);
    assert.match(sh.run('sudo fdisk -l /dev/sdb').out, /\n\/dev\/sdb2 +1026048 4194303 3168256  1.5G 83 Linux\n/);
    const less = sh.run("printf 'd\\n2\\nt\\n7\\nw\\n' | sudo fdisk /dev/sdb");
    assert.match(less.out, /Partition number \(1,2, default 2\): \nPartition 2 has been deleted\./);
    assert.match(less.out, /Changed type of partition 'Linux' to 'HPFS\/NTFS\/exFAT'/);
    assert.equal(partitions(sh).length, 1);
});

test('fdisk refuses values outside the free space', () => {
    const sh = shell();
    const r = sh.run("printf 'd\\nn\\n\\n9\\n1\\n12\\n\\n+5G\\n\\nn\\nx\\n' | sudo fdisk /dev/sdb");
    assert.match(r.out, /No partition is defined yet!/);
    assert.equal(r.out.match(/Value out of range\./g).length, 3);
    assert.match(r.out, /of size 2 GiB\./);
    assert.match(r.out, /No free sectors available\./);
    assert.match(r.out, /x: unknown command/);
});

test('in the terminal fdisk takes the next lines, and they replay', () => {
    const sh = shell();
    sh.run('sudo fdisk /dev/sdb');
    assert.equal(sh.session.prompt, 'Command (m for help): ');
    for (const line of ['n', '', '', '', '+1G', 'w']) {
        sh.run(line);
    }
    assert.equal(sh.session, null);
    assert.equal(partitions(sh)[0].sectors, 2097152);
    const snap = buildSnapshot(sh);
    assert.equal(snap.history.length, 7);
    assert.equal(snap.clock, snap.startClock + 60 * 7);
    const again = shell();
    snap.history.forEach((line) => again.run(line));
    assert.deepEqual(partitions(again), partitions(sh));
});

test('Ctrl+C leaves fdisk without writing', () => {
    const sh = shell();
    ['sudo fdisk /dev/sdb', 'n', '', '', '', '', '\x03'].forEach((line) => sh.run(line));
    assert.equal(sh.session, null);
    assert.equal(sh.status, 130);
    assert.deepEqual(partitions(sh), []);
    assert.equal(sh.run('whoami').out, 'student\n');
});

test('mkfs asks in the terminal before it overwrites a file system', () => {
    const sh = shell(DATA);
    const uuid = partitions(sh)[0].uuid;
    sh.run('sudo mkfs.ext4 /dev/sdb1');
    assert.equal(sh.session.prompt, 'Proceed anyway? (y,N) ');
    sh.run('n');
    assert.equal(sh.status, 1);
    assert.equal(partitions(sh)[0].uuid, uuid);
    assert.equal(sh.run('sudo mkfs.ext4 -F -q -L new /dev/sdb1').out, '');
    assert.notEqual(partitions(sh)[0].uuid, uuid);
    assert.equal(sh.run('sudo mkfs.vfat -n USB /dev/sdb1').code, 0);
    assert.match(sh.run('blkid /dev/sdb1').out, /LABEL="USB" UUID="[0-9A-F]{4}-[0-9A-F]{4}" BLOCK_SIZE="512" TYPE="vfat"/);
    assert.equal(sh.run('mkfs.ext4 /dev/sdb1').code, 1);
    assert.equal(sh.run('sudo mkfs.ext4 /dev/sdb').code, 1);
});

test('mounted files stay on their file system', () => {
    const sh = shell(DATA);
    sh.run('sudo mkdir -p /mnt/data');
    assert.match(sh.run('mount /dev/sdb1 /mnt/data').err, /must be superuser to use mount/);
    assert.equal(sh.run('sudo mount /dev/sdb1 /mnt/data').code, 0);
    assert.equal(sh.run('ls /mnt/data').out, 'lost+found\n');
    sh.run('echo hi | sudo tee /mnt/data/a.txt');
    assert.match(sh.run('mount').out, /^\/dev\/sdb1 on \/mnt\/data type ext4 \(rw,relatime\)$/m);
    assert.match(sh.run('df -h /mnt/data/a.txt').out, /\n\/dev\/sdb1 +\S+ +\S+ +\S+ +1% \/mnt\/data\n$/);
    assert.match(sh.run('sudo mount /dev/sdb1 /mnt/data').err, /already mounted on \/mnt\/data/);
    assert.equal(sh.run('sudo mkfs.ext4 /dev/sdb1').err, '/dev/sdb1 is mounted; will not make a filesystem here!\n');
    assert.match(sh.run('sudo rmdir /mnt/data').err, /Device or resource busy/);
    sh.run('cd /mnt/data');
    assert.equal(sh.run('sudo umount /mnt/data').err, 'umount: /mnt/data: target is busy.\n');
    sh.run('cd');
    assert.equal(sh.run('sudo umount /dev/sdb1').code, 0);
    assert.equal(sh.run('ls /mnt/data').out, '');
    assert.equal(sh.run('sudo umount /mnt/data').err, 'umount: /mnt/data: not mounted.\n');
    sh.run('sudo mkdir /mnt/other');
    sh.run('sudo mount /dev/sdb1 /mnt/other');
    assert.equal(sh.run('cat /mnt/other/a.txt').out, 'hi\n');
    assert.equal(sh.run('cd /mnt/other/lost+found/..; pwd').code, 0);
});

test('mount errors', () => {
    const sh = shell(DATA);
    sh.run('sudo mkdir /m');
    const cases = [['/dev/sdb9 /m', /special device \/dev\/sdb9 does not exist/, 32],
        ['/dev/sdb1 /nodir', /mount point does not exist/, 32], ['/dev/sdb /m', /wrong fs type/, 32],
        ['-t vfat /dev/sdb1 /m', /wrong fs type/, 32], ['/m', /can't find in \/etc\/fstab/, 1]];
    for (const [args, message, code] of cases) {
        const r = sh.run(`sudo mount ${args}`);
        assert.match(r.err, message);
        assert.equal(r.code, code);
    }
    assert.equal(sh.run('sudo umount /nonexist').err, 'umount: /nonexist: no mount point specified.\n');
});

test('/etc/fstab: mount -a and mount by directory', () => {
    const sh = shell(DATA);
    sh.run('sudo mkdir -p /srv/data');
    sh.run('echo "LABEL=data /srv/data ext4 defaults 0 2" | sudo tee -a /etc/fstab');
    assert.match(sh.run('sudo mount -av').out, /^\/srv\/data +: successfully mounted$/m);
    assert.match(sh.run('sudo mount -av').out, /^\/srv\/data +: already mounted$/m);
    sh.run('sudo umount /srv/data');
    assert.equal(sh.run('sudo mount /srv/data').code, 0);
    assert.equal(partitions(sh)[0].mountpoint, '/srv/data');
    sh.run('sudo umount /srv/data');
    sh.run('echo "UUID=0000 /srv/data ext4 defaults 0 2" | sudo tee -a /etc/fstab');
    assert.match(sh.run('sudo mount -a').err, /special device UUID=0000 does not exist/);
});

test('a read-only look at lsblk -f', () => {
    const out = shell(DATA).run('lsblk -f /dev/sdb').out.split('\n');
    assert.match(out[0], /^NAME +FSTYPE FSVER LABEL UUID +FSAVAIL FSUSE% MOUNTPOINTS$/);
    assert.match(out[2], /^└─sdb1 ext4 +1\.0 +data +[0-9a-f-]{36}/);
});

test('fdisk: an extended partition holds logical partitions, which are renumbered', () => {
    const sh = shell();
    const made = sh.run("printf 'n\\n\\n\\n\\n+500M\\nn\\ne\\n\\n\\n\\nn\\n\\n+300M\\nn\\n\\n+200M\\np\\nw\\n' " +
        '| sudo fdisk /dev/sdb').out;
    assert.match(made, /\(1 primary, 0 extended, 3 free\)\n {3}e {3}extended/);
    assert.match(made, /Created a new partition 2 of type 'Extended' and of size 1\.5 GiB\./);
    assert.match(made, /Adding logical partition 5\nFirst sector \(1028096-4194303, default 1028096\)/);
    assert.match(made, /\n\/dev\/sdb2 +1026048 4194303 3168256 {2}1\.5G {2}5 Extended\n/);
    assert.deepEqual(partitions(sh).map((p) => [p.device, p.start === undefined, p.sectors]),
        [['/dev/sdb1', true, 1024000], ['/dev/sdb2', true, 3168256], ['/dev/sdb5', true, 614400],
            ['/dev/sdb6', true, 409600]]);
    assert.match(sh.run('lsblk /dev/sdb').out, /sdb2 +8:18 +0 +1K +0 part/);
    assert.match(sh.run('sudo mkfs.ext4 /dev/sdb2').err, /extended partition/);
    sh.run('sudo mkfs.ext4 -q -L second /dev/sdb6');
    const less = sh.run("printf 'd\\n5\\nw\\n' | sudo fdisk /dev/sdb").out;
    assert.match(less, /Partition number \(1,2,5,6, default 6\): \nPartition 5 has been deleted\./);
    assert.equal(partitions(sh)[2].device, '/dev/sdb5');
    assert.equal(partitions(sh)[2].label, 'second');
    sh.run("printf 'd\\n2\\nw\\n' | sudo fdisk /dev/sdb");
    assert.equal(partitions(sh).length, 1);
});

test('fdisk: with room left next to the extended partition the menu offers a logical one', () => {
    const sh = shell();
    const out = sh.run("printf 'n\\ne\\n\\n\\n+1G\\nn\\nl\\n\\n\\np\\nq\\n' | sudo fdisk /dev/sdb").out;
    assert.match(out, /\(0 primary, 1 extended, 3 free\)\n {3}l {3}logical \(numbered from 5\)\nSelect \(default p\): /);
    assert.match(out, /Adding logical partition 5\nFirst sector \(4096-2099199, default 4096\)/);
});

test('fdisk: the fourth partition is offered as the extended one, a fifth needs it', () => {
    const sh = shell();
    const three = 'n\\n\\n\\n\\n+100M\\n'.repeat(3);
    const out = sh.run(`printf '${three}n\\np\\n\\n+100M\\nn\\nq\\n' | sudo fdisk /dev/sdb`).out;
    assert.match(out, /Select \(default e\): Selected partition 4\n/);
    assert.match(out, /To create more partitions, first replace a primary with an extended partition\./);
    const dflt = sh.run(`printf '${three}n\\n\\n\\n\\nn\\n\\n\\np\\nq\\n' | sudo fdisk /dev/sdb`).out;
    assert.match(dflt, /Using default response e\.\nSelected partition 4\n/);
    assert.match(dflt, /All space for primary partitions is in use\.\nAdding logical partition 5\n/);
});

test('fdisk: GPT tables', () => {
    const sh = shell();
    const made = sh.run("printf 'g\\nn\\n\\n\\n+500M\\nn\\n\\n\\n\\nt\\n2\\nswap\\nt\\n1\\n999\\na\\np\\nw\\n' " +
        '| sudo fdisk /dev/sdb').out;
    assert.match(made, /Created a new GPT disklabel \(GUID: [0-9A-F-]{36}\)\./);
    assert.match(made, /Partition number \(1-128, default 1\): First sector \(2048-4194270, default 2048\)/);
    assert.match(made, /\(1026048-4194270, default 4192255\)/);
    assert.match(made, /Changed type of partition 'Linux filesystem' to 'Linux swap'\./);
    assert.match(made, /Type of partition 1 is unchanged: Linux filesystem\./);
    assert.match(made, /a: unknown command/);
    assert.match(made, /Device +Start +End Sectors {2}Size Type\n\/dev\/sdb1 +2048 1026047 1024000 {2}500M Linux filesystem\n/);
    assert.deepEqual(partitions(sh).map((p) => [p.table, p.type, p.sectors]),
        [['gpt', '20', 1024000], ['gpt', '19', 3166208]]);
    assert.match(sh.run('blkid /dev/sdb').out, /PTUUID="[0-9a-f-]{36}" PTTYPE="gpt"/);
    assert.match(sh.run('blkid /dev/sdb2').out, /PARTUUID="[0-9a-f-]{36}"/);
    const back = sh.run("printf 'o\\nq\\n' | sudo fdisk /dev/sdb").out;
    assert.match(back, /The device contains 'gpt' signature and it will be removed by a write command\./);
    assert.equal(partitions(sh).length, 2);
});

test('swap: mkswap, swapon, swapoff and free', () => {
    const sh = shell({disks: {sdb: [{size: '512M'}]}});
    assert.match(sh.run('swapon --show').out, /^NAME +TYPE +SIZE USED PRIO\n\/swapfile +file +2G +0B +-2\n$/);
    assert.equal(sh.run('sudo swapon /dev/sdb1').err, 'swapon: /dev/sdb1: read swap header failed\n');
    assert.equal(sh.run('mkswap /dev/sdb1').err, 'mkswap: cannot open /dev/sdb1: Permission denied\n');
    assert.match(sh.run('sudo mkswap -L swap1 /dev/sdb1').out,
        /^Setting up swapspace version 1, size = 512 MiB \(536866816 bytes\)\nLABEL=swap1, UUID=[0-9a-f-]{36}\n$/);
    assert.match(sh.run('blkid /dev/sdb1').out, /LABEL="swap1" UUID="[0-9a-f-]{36}" TYPE="swap" PARTUUID=/);
    assert.equal(sh.run('swapon /dev/sdb1').code, 255);
    assert.match(sh.run('sudo swapon -v LABEL=swap1').out, /\nswapon \/dev\/sdb1\n$/);
    assert.match(sh.run('free').out, /^Swap: +2621432 +0 +2621432$/m);
    assert.match(sh.run('lsblk /dev/sdb').out, /sdb1 .*part \[SWAP\]/);
    assert.match(sh.run('swapon -s').out, /\n\/dev\/sdb1 {31}partition\t524284\t\t0\t\t-3\n/);
    assert.equal(sh.run('sudo swapon /dev/sdb1').err, 'swapon: /dev/sdb1: swapon failed: Device or resource busy\n');
    assert.equal(sh.run('sudo mkswap /dev/sdb1').err, 'mkswap: error: /dev/sdb1 is mounted; will not make swapspace\n');
    assert.match(sh.run('sudo mkfs.ext4 /dev/sdb1').err, /apparently in use by the system/);
    sh.run('sudo mkdir /m');
    assert.match(sh.run('sudo mount /dev/sdb1 /m').err, /unknown filesystem type 'swap'/);
    assert.match(sh.run("printf 'd\\nw\\nq\\n' | sudo fdisk /dev/sdb").out, /Device or resource busy/);
    assert.equal(sh.run('swapoff /dev/sdb1').err, 'swapoff: Not superuser.\n');
    assert.equal(sh.run('sudo swapoff -v /dev/sdb1').out, 'swapoff /dev/sdb1\n');
    assert.equal(sh.run('sudo swapoff /dev/sdb1').err, 'swapoff: /dev/sdb1: swapoff failed: Invalid argument\n');
    sh.run('sudo swapoff -a');
    assert.equal(sh.run('swapon --show').out, '');
    assert.match(sh.run('free -h').out, /^Swap: +0B +0B +0B$/m);
    sh.run('echo "/dev/sdb1 none swap sw 0 0" | sudo tee -a /etc/fstab');
    assert.equal(sh.run('sudo swapon -a').code, 0);
    assert.match(sh.run('sudo swapon -av').out, /swapon: \/swapfile: already active -- ignored\n/);
    assert.match(sh.run('free').out, /^Swap: +2621432 /m);
});
