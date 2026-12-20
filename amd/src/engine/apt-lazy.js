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
 * Simulated packages with apt, apt-get and dpkg over a small local catalog. Removing a package takes its commands away,
 * installing gives them back; nothing is downloaded. The messages follow apt 2.7 and dpkg 1.22 as on Ubuntu 24.04,
 * sizes are estimates.
 *
 * @module     filter_shelllab/engine/apt-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {interact} from './interact-lazy';
import {compareBytes} from './vfs-lazy';

const ARCHIVE = 'http://archive.ubuntu.com/ubuntu';

/** The packages of the catalog. Sizes: download in bytes, installed in kB. */
export const CATALOG = {
    acl: {version: '2.3.2-1build1', arch: 'amd64', section: 'main', download: 39400, size: 197, installed: true,
        commands: ['getfacl', 'setfacl'], description: 'access control list - utilities'},
    bc: {version: '1.07.1-3ubuntu4', arch: 'amd64', section: 'main', download: 87400, size: 225, installed: true,
        commands: ['bc'], description: 'GNU bc arbitrary precision calculator language'},
    cowsay: {version: '3.03+dfsg2-8', arch: 'all', section: 'universe', download: 18600, size: 93, installed: false,
        commands: ['cowsay'], depends: ['libtext-charwidth-perl'], bin: '/usr/games',
        description: 'configurable talking cow'},
    hello: {version: '2.10-3build1', arch: 'amd64', section: 'main', download: 26000, size: 106, installed: false,
        commands: ['hello'], description: 'example package based on GNU hello'},
    'libtext-charwidth-perl': {version: '0.04-11build3', arch: 'amd64', section: 'main', download: 9300, size: 43,
        installed: false, commands: [], description: 'get display widths of characters on the terminal'},
    nginx: {version: '1.24.0-2ubuntu7', arch: 'amd64', section: 'main', download: 521000, size: 1596, installed: true,
        commands: ['nginx'], bin: '/usr/sbin', service: 'nginx', description: 'small, powerful, scalable web/proxy server'},
    quota: {version: '4.06-1build4', arch: 'amd64', section: 'main', download: 214000, size: 1210, installed: true,
        commands: ['quota', 'setquota', 'repquota'], description: 'disk quota management tools'},
    rsync: {version: '3.2.7-1ubuntu1', arch: 'amd64', section: 'main', download: 435000, size: 733, installed: true,
        commands: ['rsync'], description: 'fast, versatile, remote (and local) file-copying tool'},
    tree: {version: '2.1.1-2ubuntu3', arch: 'amd64', section: 'universe', download: 47100, size: 111, installed: true,
        commands: ['tree'], description: 'displays an indented directory tree, in color'},
    xxd: {version: '2:9.1.0016-1ubuntu7', arch: 'amd64', section: 'main', download: 63600, size: 144, installed: true,
        commands: ['xxd'], description: 'tool to make (or reverse) a hex dump'},
};

const NAMES = Object.keys(CATALOG).sort(compareBytes);
const known = (name) => Object.prototype.hasOwnProperty.call(CATALOG, name);

/**
 * The files of a package.
 *
 * @param {string} name
 * @returns {string[]}
 */
const filesOf = (name) => {
    const p = CATALOG[name];
    const bin = p.bin || '/usr/bin';
    return ['/.', '/usr', bin, ...p.commands.map((c) => `${bin}/${c}`), '/usr/share', '/usr/share/doc',
        `/usr/share/doc/${name}`, `/usr/share/doc/${name}/copyright`];
};

/** The first bytes of the file of a program: they name the command that the file runs. */
const PROGRAM = /^\u007fELF ShellLab program ([a-z0-9._+-]+)\n$/;

const programText = (command) => `\u007fELF ShellLab program ${command}\n`;

const copyrightText = (name) => `The package ${name} is simulated by ShellLab.\n`;

/**
 * The command that a file runs when it is a program of a package (or a copy of one), otherwise null.
 *
 * @param {string} content
 * @returns {string|null}
 */
export const programCommand = (content) => {
    const m = PROGRAM.exec(content);
    return m ? m[1] : null;
};

/**
 * What a package puts into the file system.
 *
 * @param {string} name
 * @returns {{path: string, text: string, mode: number}[]}
 */
const contentsOf = (name) => {
    const p = CATALOG[name];
    return [...p.commands.map((c) => ({path: `${p.bin || '/usr/bin'}/${c}`, text: programText(c), mode: 0o755})),
        {path: `/usr/share/doc/${name}/copyright`, text: copyrightText(name), mode: 0o644}];
};

/**
 * Change the file system as root.
 *
 * @param {Object} vfs
 * @param {Function} fn
 */
const asRoot = (vfs, fn) => {
    const saved = [vfs.uid, vfs.gid];
    vfs.uid = 0;
    vfs.gid = 0;
    try {
        fn();
    } finally {
        [vfs.uid, vfs.gid] = saved;
    }
};

/**
 * Write the files of a package; a file that is already there is left alone.
 *
 * @param {Object} vfs
 * @param {string} name
 */
const unpack = (vfs, name) => asRoot(vfs, () => {
    for (const file of contentsOf(name)) {
        let directory = '';
        for (const part of file.path.split('/').slice(1, -1)) {
            directory += `/${part}`;
            if (!vfs.exists(directory, '/')) {
                vfs.mkdir(directory, '/', 0o755).mode = 0o755;
            }
        }
        if (!vfs.exists(file.path, '/', false)) {
            const node = vfs.writeFile(file.path, '/', '');
            node.mode = file.mode;
            vfs.setSystemContent(node, file.text);
        }
    }
});

/**
 * Delete the files of a package that nobody changed, and its documentation directory when it is empty.
 *
 * @param {Object} vfs
 * @param {string} name
 */
const erase = (vfs, name) => asRoot(vfs, () => {
    for (const file of contentsOf(name)) {
        if (vfs.exists(file.path, '/', false) && vfs.get(file.path, '/', false).content === file.text) {
            vfs.unlink(file.path, '/');
        }
    }
    const doc = `/usr/share/doc/${name}`;
    if (vfs.exists(doc, '/', false) && !vfs.entries(vfs.get(doc, '/')).length) {
        vfs.rmdir(doc, '/');
    }
});

/**
 * "47.1 kB" as apt prints sizes (powers of 1000).
 *
 * @param {number} bytes
 * @returns {string}
 */
const bytesText = (bytes) => {
    if (bytes < 1000) {
        return `${bytes} B`;
    }
    const [value, unit] = bytes < 1000000 ? [bytes / 1000, 'kB'] : [bytes / 1000000, 'MB'];
    return `${value < 100 ? value.toFixed(1) : Math.round(value)} ${unit}`;
};

/** The installed packages and the state of the package lists. */
export class Packages {
    /**
     * @param {Object} sh the Shell
     */
    constructor(sh) {
        this.sh = sh;
        /** False until apt update when a scenario starts with empty package lists. */
        this.updated = true;
        /** Installed packages: name => true when it came as a dependency. */
        this.installed = {};
        /** Implementations of the commands of packages that are not installed. */
        this.stash = {};
        for (const name of NAMES) {
            if (CATALOG[name].installed) {
                this.add(name);
            } else {
                this.installed[name] = false;
                this.remove(name);
            }
        }
    }

    /**
     * @param {string} name
     * @returns {boolean}
     */
    has(name) {
        return Object.prototype.hasOwnProperty.call(this.installed, name);
    }

    /**
     * @param {string} name
     * @param {boolean} [auto=false] installed as a dependency
     */
    add(name, auto = false) {
        this.installed[name] = auto;
        unpack(this.sh.vfs, name);
        for (const command of CATALOG[name].commands) {
            if (this.stash[command]) {
                this.sh.commands[command] = this.stash[command];
                delete this.stash[command];
            }
        }
    }

    /**
     * @param {string} name
     */
    remove(name) {
        const service = CATALOG[name].service;
        if (service && this.has(name)) {
            this.sh.services.stop(service);
            this.sh.services.units[service].enabled = false;
        }
        delete this.installed[name];
        erase(this.sh.vfs, name);
        for (const command of CATALOG[name].commands) {
            if (this.sh.commands[command]) {
                this.stash[command] = this.sh.commands[command];
                delete this.sh.commands[command];
            }
        }
    }

    /**
     * The package that would provide a missing command.
     *
     * @param {string} command
     * @returns {string|null}
     */
    provider(command) {
        return NAMES.find((n) => !this.has(n) && CATALOG[n].commands.includes(command)) || null;
    }

    /**
     * The directory of an installed command.
     *
     * @param {string} command
     * @returns {string}
     */
    directory(command) {
        const name = NAMES.find((n) => CATALOG[n].commands.includes(command));
        return (name && CATALOG[name].bin) || '/usr/bin';
    }

    /**
     * Set the starting state of a scenario.
     *
     * @param {Object} state {installed: [], removed: [], updated: boolean}
     */
    setup(state) {
        if (!state) {
            return;
        }
        const list = (value) => (Array.isArray(value) ? value.filter(known) : []);
        for (const name of list(state.removed)) {
            this.remove(name);
        }
        for (const name of list(state.installed)) {
            this.withDependencies([name]).forEach((n) => this.add(n, n !== name));
        }
        if (state.updated === false) {
            this.updated = false;
        }
    }

    /**
     * The packages that are missing for the ones asked for, dependencies first.
     *
     * @param {string[]} names
     * @returns {string[]}
     */
    withDependencies(names) {
        const out = [];
        const visit = (name) => {
            if (this.has(name) || out.includes(name)) {
                return;
            }
            (CATALOG[name].depends || []).forEach(visit);
            out.push(name);
        };
        names.forEach(visit);
        return out;
    }

    /**
     * Installed dependencies that no installed package needs any more.
     *
     * @param {string[]} [without] packages treated as removed
     * @returns {string[]}
     */
    unused(without = []) {
        const left = Object.keys(this.installed).filter((n) => !without.includes(n));
        return left.filter((n) => this.installed[n] && !left.some((m) => (CATALOG[m].depends || []).includes(n)))
            .sort(compareBytes);
    }

    /**
     * The installed packages for the snapshot of an attempt.
     *
     * @returns {string[]}
     */
    list() {
        return Object.keys(this.installed).sort(compareBytes);
    }
}

/**
 * A line of package names as apt indents it.
 *
 * @param {string[]} names
 * @returns {string}
 */
const indented = (names) => `  ${names.slice().sort(compareBytes).join(' ')}\n`;

const READING = 'Reading package lists... Done\nBuilding dependency tree... Done\nReading state information... Done\n';

const summary = (added, removed) => `0 upgraded, ${added} newly installed, ${removed} to remove and 0 not upgraded.\n`;

/**
 * Report that apt needs root.
 *
 * @param {Object} ctx
 * @returns {number}
 */
const locked = (ctx) => {
    ctx.err('E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\n' +
        'E: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?\n');
    return 100;
};

const update = (ctx) => {
    if (ctx.shell.vfs.uid !== 0) {
        ctx.out('Reading package lists... Done\n');
        ctx.err('E: Could not open lock file /var/lib/apt/lists/lock - open (13: Permission denied)\n' +
            'E: Unable to lock directory /var/lib/apt/lists/\n');
        return 100;
    }
    ctx.shell.packages.updated = true;
    ctx.out(`Hit:1 ${ARCHIVE} noble InRelease\nGet:2 ${ARCHIVE} noble-updates InRelease [126 kB]\n` +
        'Get:3 http://security.ubuntu.com/ubuntu noble-security InRelease [126 kB]\nFetched 252 kB in 1s (310 kB/s)\n' +
        `${READING}All packages are up to date.\n`);
    return 0;
};

/**
 * Ask "Do you want to continue?" and run the action unless the answer is no.
 *
 * @param {Object} ctx
 * @param {boolean} ask
 * @param {Function} action (out)
 * @returns {number}
 */
const confirmed = (ctx, ask, action) => {
    if (!ask) {
        action(ctx.out);
        return 0;
    }
    return interact(ctx, function*(out) {
        const answer = String(yield 'Do you want to continue? [Y/n] ').trim();
        if (answer !== '' && !/^y(es)?$/i.test(answer)) {
            out('Abort.\n');
            return 1;
        }
        action(out);
        return 0;
    }, 'Abort.\n');
};

const install = (ctx, names, yes) => {
    const packages = ctx.shell.packages;
    if (ctx.shell.vfs.uid !== 0) {
        return locked(ctx);
    }
    ctx.out(READING);
    const missing = names.find((n) => !known(n) || (!packages.has(n) && !packages.updated));
    if (missing !== undefined) {
        ctx.err(`E: Unable to locate package ${missing}\n`);
        return 100;
    }
    for (const n of names.filter((x) => packages.has(x))) {
        ctx.out(`${n} is already the newest version (${CATALOG[n].version}).\n`);
        packages.installed[n] = false;
    }
    const added = packages.withDependencies(names);
    const extra = added.filter((n) => !names.includes(n));
    if (extra.length) {
        ctx.out(`The following additional packages will be installed:\n${indented(extra)}`);
    }
    if (added.length) {
        ctx.out(`The following NEW packages will be installed:\n${indented(added)}`);
    }
    ctx.out(summary(added.length, 0));
    if (!added.length) {
        return 0;
    }
    const download = added.reduce((n, x) => n + CATALOG[x].download, 0);
    const size = added.reduce((n, x) => n + CATALOG[x].size, 0);
    ctx.out(`Need to get ${bytesText(download)} of archives.\n` +
        `After this operation, ${bytesText(size * 1024)} of additional disk space will be used.\n`);
    return confirmed(ctx, extra.length > 0 && !yes, (out) => {
        added.forEach((n, i) => {
            const p = CATALOG[n];
            out(`Get:${i + 1} ${ARCHIVE} noble/${p.section} amd64 ${n} ${p.arch} ${p.version} [${bytesText(p.download)}]\n`);
        });
        out(`Fetched ${bytesText(download)} in 0s\n`);
        for (const n of added) {
            const p = CATALOG[n];
            packages.add(n, !names.includes(n));
            out(`Selecting previously unselected package ${n}.\n` +
                `Preparing to unpack .../${n}_${p.version.replace(':', '%3a')}_${p.arch}.deb ...\n` +
                `Unpacking ${n} (${p.version}) ...\n`);
        }
        for (const n of added) {
            out(`Setting up ${n} (${CATALOG[n].version}) ...\n`);
            // As on Ubuntu, a new service is enabled and started.
            const service = CATALOG[n].service;
            if (service) {
                ctx.shell.services.units[service].enabled = true;
                ctx.shell.services.start(service);
            }
        }
    });
};

/**
 * Remove packages and the packages that depend on them.
 *
 * @param {Object} ctx
 * @param {string[]} names
 * @param {Object} options
 * @param {boolean} options.yes do not ask
 * @param {boolean} options.purge
 * @param {boolean} options.auto remove unused dependencies too (apt autoremove or --autoremove)
 * @returns {number}
 */
const remove = (ctx, names, {yes, purge, auto}) => {
    const packages = ctx.shell.packages;
    if (ctx.shell.vfs.uid !== 0) {
        return locked(ctx);
    }
    ctx.out(READING);
    const missing = names.find((n) => !known(n));
    if (missing !== undefined) {
        ctx.err(`E: Unable to locate package ${missing}\n`);
        return 100;
    }
    names.filter((n) => !packages.has(n)).forEach((n) => ctx.out(`Package '${n}' is not installed, so not removed\n`));
    const gone = names.filter((n) => packages.has(n));
    for (let i = 0; i < gone.length; i++) {
        packages.list().filter((m) => (CATALOG[m].depends || []).includes(gone[i]) && !gone.includes(m))
            .forEach((m) => gone.push(m));
    }
    const unused = packages.unused(gone);
    if (auto) {
        gone.push(...unused);
    } else if (unused.length) {
        ctx.out(`The following ${unused.length === 1 ? 'package was' : 'packages were'} automatically installed and ` +
            `${unused.length === 1 ? 'is' : 'are'} no longer required:\n${indented(unused)}` +
            `Use 'sudo apt autoremove' to remove ${unused.length === 1 ? 'it' : 'them'}.\n`);
    }
    if (gone.length) {
        ctx.out(`The following packages will be REMOVED:\n${indented(gone.map((n) => (purge ? `${n}*` : n)))}`);
    }
    ctx.out(summary(0, gone.length));
    if (!gone.length) {
        return 0;
    }
    const size = gone.reduce((n, x) => n + CATALOG[x].size, 0);
    ctx.out(`After this operation, ${bytesText(size * 1024)} disk space will be freed.\n`);
    return confirmed(ctx, !yes, (out) => {
        for (const n of gone) {
            out(`Removing ${n} (${CATALOG[n].version}) ...\n`);
            packages.remove(n);
        }
    });
};

/**
 * Does a shell pattern (or an exact name) match?
 *
 * @param {string} pattern
 * @param {string} name
 * @returns {boolean}
 */
const matches = (pattern, name) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*').replace(/\?/g, '.')}$`).test(name);

/**
 * The names apt knows about: everything after apt update, otherwise the installed packages.
 *
 * @param {Object} sh
 * @returns {string[]}
 */
const visible = (sh) => NAMES.filter((n) => sh.packages.updated || sh.packages.has(n));

const listPackages = (ctx, patterns, onlyInstalled, upgradable) => {
    const packages = ctx.shell.packages;
    ctx.out('Listing... Done\n');
    if (upgradable) {
        return 0;
    }
    visible(ctx.shell)
        .filter((n) => (!onlyInstalled || packages.has(n)) && (!patterns.length || patterns.some((p) => matches(p, n))))
        .forEach((n) => {
            const p = CATALOG[n];
            const state = packages.has(n) ? ` [installed${packages.installed[n] ? ',automatic' : ''}]` : '';
            ctx.out(`${n}/noble ${p.version} ${p.arch}${state}\n`);
        });
    return 0;
};

const search = (ctx, words) => {
    if (!words.length) {
        ctx.err('E: You must give at least one search pattern\n');
        return 100;
    }
    ctx.out('Sorting... Done\nFull Text Search... Done\n');
    visible(ctx.shell)
        .filter((n) => words.every((w) => `${n} ${CATALOG[n].description}`.toLowerCase().includes(w.toLowerCase())))
        .forEach((n) => {
            const p = CATALOG[n];
            ctx.out(`${n}/noble ${p.version} ${p.arch}${ctx.shell.packages.has(n) ? ' [installed]' : ''}\n` +
                `  ${p.description}\n\n`);
        });
    return 0;
};

/**
 * The fields of a package as apt show and dpkg -s print them.
 *
 * @param {string} name
 * @param {string} extra lines after the name
 * @returns {string}
 */
const record = (name, extra) => {
    const p = CATALOG[name];
    return `Package: ${name}\n${extra}Section: ${p.section}\nInstalled-Size: ${p.size}\nArchitecture: ${p.arch}\n` +
        `Version: ${p.version}\n${p.depends ? `Depends: ${p.depends.join(', ')}\n` : ''}Description: ${p.description}\n`;
};

const show = (ctx, names) => {
    let code = 0;
    for (const n of names) {
        if (visible(ctx.shell).includes(n)) {
            ctx.out(`${record(n, '')}\n`);
        } else {
            ctx.err(`N: Unable to locate package ${n}\n`);
            code = 100;
        }
    }
    if (code) {
        ctx.err('E: No packages found\n');
    }
    return code;
};

const FLAGS = ['-y', '--yes', '--assume-yes', '-q', '-qq', '--quiet', '--installed', '--upgradable', '--purge', '--autoremove',
    '--auto-remove', '--no-install-recommends'];

const apt = (ctx) => {
    const flags = new Set();
    const words = [];
    for (const a of ctx.args) {
        if (!a.startsWith('-')) {
            words.push(a);
        } else if (FLAGS.includes(a)) {
            flags.add(a);
        } else {
            ctx.err(`E: Command line option '${a}' is not understood\n`);
            return 100;
        }
    }
    const [verb, ...names] = words;
    const yes = flags.has('-y') || flags.has('--yes') || flags.has('--assume-yes');
    const auto = flags.has('--autoremove') || flags.has('--auto-remove');
    switch (verb) {
        case undefined:
            ctx.out(`Usage: ${ctx.name} [options] command\n\nCommands: update, install, remove, purge, autoremove, upgrade` +
                `${ctx.name === 'apt' ? ', list, search, show' : ''}\n`);
            return 0;
        case 'update':
            return update(ctx);
        case 'install':
            return install(ctx, names, yes);
        case 'remove':
        case 'purge':
            return remove(ctx, names, {yes, purge: verb === 'purge' || flags.has('--purge'), auto});
        case 'autoremove':
            return remove(ctx, names, {yes, purge: flags.has('--purge'), auto: true});
        case 'upgrade':
        case 'full-upgrade':
        case 'dist-upgrade':
            if (ctx.shell.vfs.uid !== 0) {
                return locked(ctx);
            }
            ctx.out(`${READING}Calculating upgrade... Done\n${summary(0, 0)}`);
            return 0;
    }
    if (ctx.name === 'apt') {
        if (verb === 'list') {
            return listPackages(ctx, names, flags.has('--installed'), flags.has('--upgradable'));
        }
        if (verb === 'search') {
            return search(ctx, names);
        }
        if (verb === 'show') {
            return show(ctx, names);
        }
    }
    ctx.err(`E: Invalid operation ${verb}\n`);
    return 100;
};

const dpkgList = (ctx, patterns) => {
    const packages = ctx.shell.packages;
    let code = 0;
    let names = packages.list();
    if (patterns.length) {
        names = names.filter((n) => patterns.some((p) => matches(p, n)));
        for (const p of patterns.filter((x) => !names.some((n) => matches(x, n)))) {
            ctx.err(`dpkg-query: no packages found matching ${p}\n`);
            code = 1;
        }
    }
    if (!names.length) {
        return code;
    }
    const width = (head, values) => Math.max(head.length, ...values.map((v) => v.length));
    const w = width('Name', names);
    const v = width('Version', names.map((n) => CATALOG[n].version));
    const row = (state, name, version, arch, text) =>
        `${state} ${name.padEnd(w)} ${version.padEnd(v)} ${arch.padEnd(12)} ${text}\n`;
    ctx.out('Desired=Unknown/Install/Remove/Purge/Hold\n' +
        '| Status=Not/Inst/Conf-files/Unpacked/halF-conf/Half-inst/trig-aWait/Trig-pend\n' +
        '|/ Err?=(none)/Reinst-required (Status,Err: uppercase=bad)\n' +
        row('||/', 'Name', 'Version', 'Architecture', 'Description') +
        `+++-${'='.repeat(w)}-${'='.repeat(v)}-${'='.repeat(12)}-${'='.repeat(32)}\n`);
    names.forEach((n) => ctx.out(row('ii ', n, CATALOG[n].version, CATALOG[n].arch, CATALOG[n].description)));
    return code;
};

const dpkg = (ctx) => {
    const [option, ...names] = ctx.args;
    const packages = ctx.shell.packages;
    if (option === '-l' || option === '--list') {
        return dpkgList(ctx, names);
    }
    const query = {'-L': 'files', '--listfiles': 'files', '-s': 'status', '--status': 'status', '-S': 'owner',
        '--search': 'owner'}[option];
    if (!query) {
        ctx.err('dpkg: error: ShellLab simulates dpkg -l, -L, -s and -S; install and remove packages with apt\n');
        return 2;
    }
    if (!names.length) {
        ctx.err(`dpkg-query: error: ${option} needs at least one argument\n`);
        return 2;
    }
    let code = 0;
    for (const n of names) {
        if (query === 'owner') {
            const found = packages.list().flatMap((p) => filesOf(p).filter((f) => f.includes(n) && f !== '/.')
                .map((f) => `${p}: ${f}\n`));
            if (found.length) {
                ctx.out(found.join(''));
            } else {
                ctx.err(`dpkg-query: no path found matching pattern ${n}\n`);
                code = 1;
            }
        } else if (!packages.has(n)) {
            ctx.err(query === 'files' ? `dpkg-query: package '${n}' is not installed\n` +
                'Use dpkg --contents (= dpkg-deb --contents) to list archive files contents.\n'
                : `dpkg-query: package '${n}' is not installed and no information is available\n` +
                'Use dpkg --info (= dpkg-deb --info) to examine archive files.\n');
            code = 1;
        } else {
            ctx.out(query === 'files' ? `${filesOf(n).join('\n')}\n` : `${record(n, 'Status: install ok installed\n')}\n`);
        }
    }
    return code;
};

/**
 * Break a message into the lines of a speech bubble.
 *
 * @param {string} text
 * @param {number} width
 * @returns {string[]}
 */
const wrap = (text, width) => {
    const lines = [];
    let line = '';
    for (let word of text.split(/\s+/).filter(Boolean)) {
        if (line && line.length + 1 + word.length > width) {
            lines.push(line);
            line = '';
        }
        while (word.length > width) {
            lines.push(word.slice(0, width));
            word = word.slice(width);
        }
        line = line ? `${line} ${word}` : word;
    }
    lines.push(line);
    return lines;
};

const cowsay = (ctx) => {
    const lines = wrap(ctx.args.length ? ctx.args.join(' ') : ctx.stdin, 39);
    const width = Math.max(...lines.map((l) => l.length));
    const sides = (i) => {
        if (lines.length === 1) {
            return ['<', '>'];
        }
        if (i === 0) {
            return ['/', '\\'];
        }
        return i === lines.length - 1 ? ['\\', '/'] : ['|', '|'];
    };
    const body = lines.map((l, i) => `${sides(i)[0]} ${l.padEnd(width)} ${sides(i)[1]}\n`).join('');
    ctx.out(` ${'_'.repeat(width + 2)}\n${body} ${'-'.repeat(width + 2)}\n` +
        '        \\   ^__^\n         \\  (oo)\\_______\n            (__)\\       )\\/\\\n' +
        '                ||----w |\n                ||     ||\n');
    return 0;
};

const hello = (ctx) => {
    const at = ctx.args.findIndex((a) => a === '-g' || a === '--greeting');
    ctx.out(`${at >= 0 && ctx.args[at + 1] !== undefined ? ctx.args[at + 1] : 'Hello, world!'}\n`);
    return 0;
};

export const aptCommands = {apt, 'apt-get': apt, dpkg, cowsay, hello};
