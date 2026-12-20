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
 * Simulated services of the machine (ssh, nginx, cron) with systemctl, journalctl and nginx -t. There is no real
 * process behind a unit: the module keeps its state and journal, and writes the journal to /var/log/syslog. The
 * messages follow systemd 255 as on Ubuntu 24.04.
 *
 * @module     filter_shelllab/engine/services-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-nested-ternary */

import {strftime} from './builtins_sys-lazy';
import {listeners} from './tls-lazy';

export const NGINX_CONF = '/etc/nginx/nginx.conf';
const SYSLOG = '/var/log/syslog';
const WANTS = '/etc/systemd/system/multi-user.target.wants';
/** Largest number of journal entries kept. */
const MAX_ENTRIES = 500;

/** The units of the machine: description, process name, state of a fresh machine. */
export const UNITS = {
    cron: {description: 'Regular background program processing daemon', process: 'cron', active: true, enabled: true},
    nginx: {description: 'A high performance web server and a reverse proxy server', process: 'nginx', active: false,
        enabled: false},
    ssh: {description: 'OpenBSD Secure Shell server', process: 'sshd', active: false, enabled: false},
};

/**
 * Check the syntax of an nginx configuration: braces and the semicolon at the end of every directive.
 *
 * @param {string} text
 * @returns {{message: string, line: number}|null} the first error
 */
export const checkNginxConfig = (text) => {
    const lines = String(text).split('\n');
    let depth = 0;
    let words = [];
    let start = 0;
    for (let i = 0; i < lines.length; i++) {
        const tokens = lines[i].match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#.*|[{};]|[^\s{};"'#]+|["']/g) || [];
        const first = tokens.find((tk) => tk[0] !== '#');
        // Only quoted arguments may continue on the next line.
        if (words.length && first !== undefined && !/^["';{]/.test(first)) {
            return {message: `directive "${words[0]}" is not terminated by ";"`, line: start};
        }
        for (const tk of tokens) {
            if (tk[0] === '#') {
                break;
            }
            if (tk === '"' || tk === "'") {
                return {message: 'unexpected end of file, expecting ";" or "}"', line: i + 1};
            }
            if (tk === '{') {
                depth++;
                words = [];
            } else if (tk === ';') {
                if (!words.length) {
                    return {message: 'unexpected ";"', line: i + 1};
                }
                words = [];
            } else if (tk === '}') {
                if (words.length || depth === 0) {
                    return {message: 'unexpected "}"', line: i + 1};
                }
                depth--;
            } else {
                if (!words.length) {
                    start = i + 1;
                }
                words.push(tk);
            }
        }
    }
    if (words.length || depth > 0) {
        return {message: 'unexpected end of file, expecting ";" or "}"', line: lines.length};
    }
    return null;
};

const DEFAULT_PORTS = [{port: 80, chain: null}];

/**
 * Read the nginx configuration and its certificates as root; a machine without the file uses the built-in default.
 *
 * @param {Object} sh
 * @returns {{listeners: Array}|{error: {message: string, line: number|null}}}
 */
const nginxConfig = (sh) => {
    const saved = sh.vfs.uid;
    sh.vfs.uid = 0;
    const read = (path) => {
        const node = sh.vfs.exists(path, '/') ? sh.vfs.get(path, '/') : null;
        return node && node.type === 'file' ? node.content : null;
    };
    try {
        const text = read(NGINX_CONF);
        if (text === null) {
            return {listeners: DEFAULT_PORTS};
        }
        const error = checkNginxConfig(text);
        return error ? {error} : listeners(text, read);
    } finally {
        sh.vfs.uid = saved;
    }
};

const nginxError = (sh) => nginxConfig(sh).error || null;

const located = (error) => (error.line === null ? error.message : `${error.message} in ${NGINX_CONF}:${error.line}`);

/** The state and journal of the units. */
export class Services {
    /**
     * @param {Object} sh the Shell
     */
    constructor(sh) {
        this.sh = sh;
        this.journal = [];
        this.pid = 600;
        this.units = {};
        for (const [name, u] of Object.entries(UNITS)) {
            this.units[name] = {state: u.active ? 'active' : 'inactive', enabled: u.enabled, since: sh.clock,
                pid: u.active ? this.nextPid() : 0};
        }
    }

    /**
     * @returns {number} a new process id
     */
    nextPid() {
        this.pid += 12;
        return this.pid;
    }

    /**
     * The unit name without ".service", or null when there is no such unit.
     *
     * @param {string} text
     * @returns {string|null}
     */
    find(text) {
        const name = String(text).replace(/\.service$/, '');
        return Object.prototype.hasOwnProperty.call(UNITS, name) && this.installed(name) ? name : null;
    }

    /**
     * Is the package of a unit installed? Only nginx can be removed.
     *
     * @param {string} name
     * @returns {boolean}
     */
    installed(name) {
        return name !== 'nginx' || !this.sh.packages || this.sh.packages.has('nginx');
    }

    /**
     * Add a journal entry and append it to /var/log/syslog.
     *
     * @param {string} unit
     * @param {string} message
     * @param {Object} [options] ident, pid, error
     */
    log(unit, message, options = {}) {
        const entry = {time: this.sh.clock, unit, ident: options.ident || 'systemd', pid: options.pid || 1, message,
            error: !!options.error};
        this.journal.push(entry);
        if (this.journal.length > MAX_ENTRIES) {
            this.journal.shift();
        }
        const vfs = this.sh.vfs;
        const saved = [vfs.uid, vfs.gid];
        vfs.uid = 0;
        vfs.gid = 0;
        try {
            const fresh = !vfs.exists(SYSLOG, '/');
            const old = fresh ? '' : vfs.get(SYSLOG, '/').content;
            const time = strftime(entry.time, '%Y-%m-%dT%H:%M:%S.000000+00:00');
            const node = vfs.writeFile(SYSLOG, '/', `${old}${time} ${this.sh.hostname} ${entry.ident}[${entry.pid}]: ${message}\n`);
            if (fresh) {
                node.mode = 0o640;
            }
        } catch (e) {
            // A full disk loses the line of the log file; the journal keeps it.
        } finally {
            [vfs.uid, vfs.gid] = saved;
        }
    }

    /**
     * Log why nginx cannot read its configuration.
     *
     * @param {{message: string, line: number|null}} error
     */
    logNginxError(error) {
        const pid = this.nextPid();
        const time = strftime(this.sh.clock, '%Y/%m/%d %H:%M:%S');
        const options = {ident: 'nginx', pid, error: true};
        this.log('nginx', `${time} [emerg] ${pid}#${pid}: ${located(error)}`, options);
        this.log('nginx', `nginx: configuration file ${NGINX_CONF} test failed`, options);
    }

    /**
     * Start a unit that is not running.
     *
     * @param {string} name
     * @returns {boolean} false when the process of the unit failed
     */
    start(name) {
        const unit = this.units[name];
        if (unit.state === 'active') {
            return true;
        }
        const title = `${name}.service - ${UNITS[name].description}`;
        this.log(name, `Starting ${title}...`);
        unit.since = this.sh.clock;
        const config = name === 'nginx' ? nginxConfig(this.sh) : {};
        if (config.error) {
            this.logNginxError(config.error);
            this.log(name, `${name}.service: Control process exited, code=exited, status=1/FAILURE`, {error: true});
            this.log(name, `${name}.service: Failed with result 'exit-code'.`, {error: true});
            this.log(name, `Failed to start ${title}.`, {error: true});
            unit.state = 'failed';
            unit.pid = 0;
            return false;
        }
        unit.state = 'active';
        unit.pid = this.nextPid();
        unit.listeners = config.listeners;
        this.log(name, `Started ${title}.`);
        return true;
    }

    /**
     * Stop a unit; a failed unit stays failed.
     *
     * @param {string} name
     */
    stop(name) {
        const unit = this.units[name];
        if (unit.state !== 'active') {
            return;
        }
        const title = `${name}.service - ${UNITS[name].description}`;
        this.log(name, `Stopping ${title}...`);
        this.log(name, `${name}.service: Deactivated successfully.`);
        this.log(name, `Stopped ${title}.`);
        unit.state = 'inactive';
        unit.since = this.sh.clock;
        unit.pid = 0;
    }

    /**
     * Let a running unit read its configuration again.
     *
     * @param {string} name
     * @returns {boolean} false when the new configuration has an error
     */
    reload(name) {
        const title = `${name}.service - ${UNITS[name].description}`;
        this.log(name, `Reloading ${title}...`);
        const config = name === 'nginx' ? nginxConfig(this.sh) : {};
        if (config.error) {
            this.logNginxError(config.error);
            this.log(name, `Reload failed for ${title}.`, {error: true});
            return false;
        }
        this.units[name].listeners = config.listeners;
        this.log(name, `Reloaded ${title}.`);
        return true;
    }

    /**
     * What listens on a TCP port: the running ssh server, or nginx as it read its configuration.
     *
     * @param {number} port
     * @returns {{port: number, chain: Array|null}|null}
     */
    listener(port) {
        if (port === 22 && this.units.ssh.state === 'active') {
            return {port, chain: null};
        }
        const nginx = this.units.nginx;
        return (nginx.state === 'active' && nginx.listeners.find((l) => l.port === port)) || null;
    }

    /**
     * Set the starting state of a scenario.
     *
     * @param {Object} states unit name => {active, enabled}
     */
    setup(states) {
        for (const [name, s] of Object.entries(states || {})) {
            if (!this.find(name) || !s) {
                continue;
            }
            if (typeof s.enabled === 'boolean') {
                this.units[name].enabled = s.enabled;
            }
            if (s.active === true) {
                this.start(name);
            } else if (s.active === false) {
                this.stop(name);
            }
        }
    }

    /**
     * The states for the snapshot of an attempt.
     *
     * @returns {Array<{name: string, active: string, enabled: boolean}>}
     */
    list() {
        return Object.keys(this.units).filter((name) => this.installed(name)).sort()
            .map((name) => ({name, active: this.units[name].state, enabled: this.units[name].enabled}));
    }
}

/**
 * "1h 2min ago" as systemctl status shows ages.
 *
 * @param {number} seconds
 * @returns {string}
 */
const ago = (seconds) => {
    if (seconds < 60) {
        return `${seconds}s ago`;
    }
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) {
        return `${minutes}min ${seconds % 60}s ago`;
    }
    const hours = Math.floor(minutes / 60);
    return hours < 24 ? `${hours}h ${minutes % 60}min ago` : `${Math.floor(hours / 24)} days ago`;
};

/**
 * A journal line as journalctl prints it.
 *
 * @param {Object} sh
 * @param {Object} e entry
 * @returns {string}
 */
const journalLine = (sh, e) => `${strftime(e.time, '%b %d %H:%M:%S')} ${sh.hostname} ${e.ident}[${e.pid}]: ${e.message}\n`;

/**
 * May the user read the journal of the system?
 *
 * @param {Object} sh
 * @returns {boolean}
 */
const readsJournal = (sh) => {
    if (sh.vfs.uid === 0) {
        return true;
    }
    const user = sh.users[sh.userName(sh.vfs.uid)];
    return !!user && (user.groups || []).some((g) => g === 'adm' || g === 'systemd-journal');
};

/**
 * The block of systemctl status for one unit.
 *
 * @param {Object} sh
 * @param {string} name
 * @returns {string}
 */
const statusText = (sh, name) => {
    const unit = sh.services.units[name];
    const since = `since ${strftime(unit.since, '%a %Y-%m-%d %H:%M:%S UTC')}; ${ago(sh.clock - unit.since)}`;
    const [dot, active] = {
        active: ['●', `active (running) ${since}`],
        inactive: ['○', 'inactive (dead)'],
        failed: ['×', `failed (Result: exit-code) ${since}`],
    }[unit.state];
    let text = `${dot} ${name}.service - ${UNITS[name].description}\n` +
        `     Loaded: loaded (/usr/lib/systemd/system/${name}.service; ${unit.enabled ? 'enabled' : 'disabled'}; ` +
        'preset: enabled)\n' +
        `     Active: ${active}\n`;
    if (unit.pid) {
        text += `   Main PID: ${unit.pid} (${UNITS[name].process})\n`;
    }
    const entries = sh.services.journal.filter((e) => e.unit === name).slice(-10);
    if (entries.length && readsJournal(sh)) {
        text += `\n${entries.map((e) => journalLine(sh, e)).join('')}`;
    }
    return text;
};

/**
 * Write or remove the symbolic link that starts a unit at boot.
 *
 * @param {Object} ctx
 * @param {string} name
 * @param {boolean} enable
 */
const setEnabled = (ctx, name, enable) => {
    const unit = ctx.shell.services.units[name];
    if (unit.enabled === enable) {
        return;
    }
    unit.enabled = enable;
    const link = `${WANTS}/${name}.service`;
    ctx.err(enable ? `Created symlink ${link} → /usr/lib/systemd/system/${name}.service.\n` : `Removed "${link}".\n`);
};

/**
 * Run start, stop, restart or reload on one unit.
 *
 * @param {Object} ctx
 * @param {string} verb
 * @param {string} text unit as typed
 * @returns {number}
 */
const control = (ctx, verb, text) => {
    const services = ctx.shell.services;
    const name = services.find(text);
    const full = `${String(text).replace(/\.service$/, '')}.service`;
    if (ctx.shell.vfs.uid !== 0) {
        ctx.err(`Failed to ${verb} ${full}: Interactive authentication required.\n` +
            `See system logs and 'systemctl status ${full}' for details.\n`);
        return 1;
    }
    if (!name) {
        ctx.err(`Failed to ${verb} ${full}: Unit ${full} not ${verb === 'stop' ? 'loaded' : 'found'}.\n`);
        return 5;
    }
    const failed = () => {
        ctx.err(`Job for ${full} failed because the control process exited with error code.\n` +
            `See "systemctl status ${full}" and "journalctl -xeu ${full}" for details.\n`);
        return 1;
    };
    if (verb === 'stop') {
        services.stop(name);
        return 0;
    }
    if (verb === 'reload') {
        if (services.units[name].state !== 'active') {
            ctx.err(`${full} is not active, cannot reload.\n`);
            return 1;
        }
        return services.reload(name) ? 0 : failed();
    }
    if (verb === 'restart') {
        services.stop(name);
    }
    return services.start(name) ? 0 : failed();
};

/**
 * Run enable or disable.
 *
 * @param {Object} ctx
 * @param {string} verb
 * @param {string[]} units
 * @param {boolean} now start or stop the units too
 * @returns {number}
 */
const toggle = (ctx, verb, units, now) => {
    const services = ctx.shell.services;
    const missing = units.find((u) => !services.find(u));
    if (missing !== undefined) {
        const full = `${missing.replace(/\.service$/, '')}.service`;
        ctx.err(verb === 'enable' ? `Failed to enable unit, unit ${full} does not exist.\n`
            : `Failed to disable unit: Unit file ${full} does not exist.\n`);
        return 1;
    }
    if (ctx.shell.vfs.uid !== 0) {
        ctx.err(`Failed to ${verb} unit: Interactive authentication required.\n`);
        return 1;
    }
    let code = 0;
    for (const text of units) {
        const name = services.find(text);
        setEnabled(ctx, name, verb === 'enable');
        if (now) {
            code = control(ctx, verb === 'enable' ? 'start' : 'stop', text) || code;
        }
    }
    return code;
};

/**
 * List the services as systemctl list-units and list-unit-files do.
 *
 * @param {Object} ctx
 * @param {boolean} files
 * @param {boolean} all
 * @returns {number}
 */
const listUnits = (ctx, files, all) => {
    const services = ctx.shell.services;
    const names = Object.keys(services.units).sort();
    if (files) {
        ctx.out(`${'UNIT FILE'.padEnd(14)}${'STATE'.padEnd(9)}PRESET\n`);
        for (const n of names) {
            ctx.out(`${`${n}.service`.padEnd(14)}${(services.units[n].enabled ? 'enabled' : 'disabled').padEnd(9)}enabled\n`);
        }
        ctx.out(`\n${names.length} unit files listed.\n`);
        return 0;
    }
    const shown = names.filter((n) => all || services.units[n].state !== 'inactive');
    const sub = {active: 'running', inactive: 'dead', failed: 'failed'};
    ctx.out(`  ${'UNIT'.padEnd(14)}LOAD   ${'ACTIVE'.padEnd(9)}${'SUB'.padEnd(8)}DESCRIPTION\n`);
    for (const n of shown) {
        const state = services.units[n].state;
        ctx.out(`${state === 'failed' ? '● ' : '  '}${`${n}.service`.padEnd(14)}loaded ${state.padEnd(9)}` +
            `${sub[state].padEnd(8)}${UNITS[n].description}\n`);
    }
    ctx.out(`\n${shown.length} loaded units listed.\n`);
    return 0;
};

/**
 * Answer is-active, is-failed and is-enabled with one word per unit.
 *
 * @param {Object} ctx
 * @param {string} verb
 * @param {string[]} units
 * @param {boolean} quiet
 * @returns {number} 0 when one of the units is in the state asked for
 */
const query = (ctx, verb, units, quiet) => {
    const services = ctx.shell.services;
    let yes = false;
    let unknown = false;
    for (const text of units) {
        const name = services.find(text);
        const unit = name ? services.units[name] : null;
        let word;
        if (verb === 'is-enabled') {
            word = unit ? (unit.enabled ? 'enabled' : 'disabled') : 'not-found';
            yes = yes || word === 'enabled';
            unknown = unknown || !unit;
        } else {
            word = unit ? unit.state : 'inactive';
            yes = yes || word === (verb === 'is-active' ? 'active' : 'failed');
        }
        if (!quiet) {
            ctx.out(`${word}\n`);
        }
    }
    if (yes) {
        return 0;
    }
    if (verb === 'is-enabled') {
        return unknown ? 4 : 1;
    }
    return verb === 'is-active' ? 3 : 1;
};

const systemctl = (ctx) => {
    const args = [];
    const flags = new Set();
    for (const a of ctx.args) {
        if (a.startsWith('-')) {
            if (!/^(--now|--no-pager|--all|-a|--quiet|-q|--full|-l|--type=service|--failed)$/.test(a)) {
                ctx.err(a.startsWith('--') ? `systemctl: unrecognized option '${a}'
`
                    : `systemctl: invalid option -- '${a[1]}'
`);
                return 1;
            }
            flags.add(a);
        } else {
            args.push(a);
        }
    }
    const [verb = 'list-units', ...units] = args;
    const all = flags.has('--all') || flags.has('-a');
    if (verb === 'list-units' || verb === 'list-unit-files') {
        if (flags.has('--failed')) {
            const bad = ctx.shell.services.list().filter((s) => s.active === 'failed');
            bad.forEach((s) => ctx.out(`● ${s.name}.service loaded failed failed ${UNITS[s.name].description}\n`));
            ctx.out(`${bad.length} loaded units listed.\n`);
            return 0;
        }
        return listUnits(ctx, verb === 'list-unit-files', all);
    }
    if (verb === 'daemon-reload') {
        if (ctx.shell.vfs.uid !== 0) {
            ctx.err('Failed to reload daemon: Interactive authentication required.\n');
            return 1;
        }
        return 0;
    }
    const verbs = ['status', 'start', 'stop', 'restart', 'reload', 'enable', 'disable', 'is-active', 'is-enabled', 'is-failed'];
    if (!verbs.includes(verb)) {
        ctx.err(`Unknown command verb '${verb}'.\n`);
        return 1;
    }
    if (verb === 'status' && !units.length) {
        ctx.shell.services.list().forEach((s) => ctx.out(`${s.name}.service: ${s.active}\n`));
        return 0;
    }
    if (!units.length) {
        ctx.err('Too few arguments.\n');
        return 1;
    }
    if (verb.startsWith('is-')) {
        return query(ctx, verb, units, flags.has('--quiet') || flags.has('-q'));
    }
    if (verb === 'enable' || verb === 'disable') {
        return toggle(ctx, verb, units, flags.has('--now'));
    }
    let code = 0;
    if (verb === 'status') {
        units.forEach((text, i) => {
            const name = ctx.shell.services.find(text);
            if (!name) {
                ctx.err(`Unit ${text.replace(/\.service$/, '')}.service could not be found.\n`);
                code = 4;
                return;
            }
            ctx.out(`${i ? '\n' : ''}${statusText(ctx.shell, name)}`);
            code = ctx.shell.services.units[name].state === 'active' ? code : code || 3;
        });
        return code;
    }
    for (const text of units) {
        code = control(ctx, verb, text) || code;
    }
    return code;
};

const journalctl = (ctx) => {
    const sh = ctx.shell;
    let unit = null;
    let count = null;
    let reverse = false;
    let errors = false;
    const args = ctx.args.slice();
    while (args.length) {
        const a = args.shift();
        let m;
        if ((m = /^(?:--unit=|-[xebqfr]*u)(.*)$/.exec(a))) {
            reverse = reverse || /^-[^-]*r[^-]*u/.test(a);
            unit = m[1] || args.shift();
        } else if ((m = /^(?:--lines=|-[xebqr]*n)([0-9]*)$/.exec(a))) {
            count = Number(m[1] || (/^[0-9]+$/.test(args[0] || '') ? args.shift() : 10));
        } else if ((m = /^(?:--priority=|-p)(.*)$/.exec(a))) {
            const level = m[1] || args.shift();
            errors = ['0', '1', '2', '3', 'emerg', 'alert', 'crit', 'err'].includes(level);
        } else if (a === '-r' || a === '--reverse') {
            reverse = true;
        } else if (!/^(-[xebqf]+|--no-pager|--boot|--follow|--catalog|--pager-end|--quiet)$/.test(a)) {
            ctx.err(a.startsWith('--') ? `journalctl: unrecognized option '${a}'\n` : `journalctl: invalid option -- '${a[1]}'\n`);
            return 1;
        }
    }
    if (!readsJournal(sh)) {
        ctx.err('Hint: You are currently not seeing messages from other users and the system.\n' +
            '      Users in groups \'adm\', \'systemd-journal\' can see all messages.\n' +
            '      Pass -q to turn off this notice.\n' +
            'No journal files were opened due to insufficient permissions.\n');
        return 1;
    }
    let entries = sh.services.journal.slice();
    if (unit !== null) {
        const name = String(unit).replace(/\.service$/, '');
        entries = entries.filter((e) => e.unit === name);
    }
    if (errors) {
        entries = entries.filter((e) => e.error);
    }
    if (count !== null) {
        entries = count ? entries.slice(-count) : [];
    }
    if (reverse) {
        entries.reverse();
    }
    ctx.out(entries.length ? entries.map((e) => journalLine(sh, e)).join('') : '-- No entries --\n');
    return 0;
};

const nginx = (ctx) => {
    if (ctx.args.length !== 1 || ctx.args[0] !== '-t') {
        ctx.err('nginx: only "nginx -t" is simulated; use systemctl to start and stop the service.\n');
        return 1;
    }
    if (ctx.shell.vfs.uid !== 0) {
        ctx.err(`nginx: [alert] could not open error log file: open() "/var/log/nginx/error.log" failed (13: Permission denied)\n` +
            `nginx: configuration file ${NGINX_CONF} test failed\n`);
        return 1;
    }
    const error = nginxError(ctx.shell);
    if (error) {
        ctx.err(`nginx: [emerg] ${located(error)}\n` +
            `nginx: configuration file ${NGINX_CONF} test failed\n`);
        return 1;
    }
    ctx.err(`nginx: the configuration file ${NGINX_CONF} syntax is ok\n` +
        `nginx: configuration file ${NGINX_CONF} test is successful\n`);
    return 0;
};

export const serviceCommands = {systemctl, journalctl, nginx};
