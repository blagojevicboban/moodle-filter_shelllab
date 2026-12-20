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
 * crontab and the jobs of the cron service. The virtual clock moves one minute with every command line, so after every
 * line the jobs of that minute run (while the cron unit is active). Their output is dropped, as on a machine without
 * mail; every start is written to the journal and /var/log/syslog.
 *
 * @module     filter_shelllab/engine/cron-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {FsError, ERRORS} from './vfs-lazy';

export const CRON_DIR = '/var/spool/cron/crontabs';
export const SYSTEM_CRONTAB = '/etc/crontab';
export const SYSTEM_CRON_DIR = '/etc/cron.d';
/** Largest number of jobs started in one minute. */
const MAX_JOBS = 20;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const FIELDS = [
    {error: 'bad minute', min: 0, max: 59},
    {error: 'bad hour', min: 0, max: 23},
    {error: 'bad day-of-month', min: 1, max: 31},
    {error: 'bad month', min: 1, max: 12, names: MONTHS, base: 1},
    {error: 'bad day-of-week', min: 0, max: 7, names: DAYS, base: 0},
];
const SHORTCUTS = {'@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0',
    '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *', '@reboot': null};

const TEMPLATE = '# Edit this file to introduce tasks to be run by cron.\n' +
    '#\n' +
    '# m h  dom mon dow   command\n';

const SYSTEM_TEMPLATE = '# /etc/crontab: system-wide crontab\n' +
    '# Unlike a crontab of a user, every line here and in the files of /etc/cron.d\n' +
    '# names the user that runs the command.\n' +
    '\n' +
    'SHELL=/bin/sh\n' +
    '\n' +
    '# m h dom mon dow user  command\n';

/**
 * The values of one schedule field.
 *
 * @param {string} text
 * @param {Object} field
 * @returns {Set<number>|null} null when the text is wrong
 */
const parseField = (text, field) => {
    const values = new Set();
    const number = (word) => {
        if (/^[0-9]+$/.test(word)) {
            return Number(word);
        }
        const i = field.names ? field.names.indexOf(word.toLowerCase()) : -1;
        return i < 0 ? NaN : i + field.base;
    };
    for (const part of text.split(',')) {
        const m = /^(\*|([0-9a-z]+)(?:-([0-9a-z]+))?)(?:\/([0-9]+))?$/i.exec(part);
        if (!m) {
            return null;
        }
        const step = m[4] === undefined ? 1 : Number(m[4]);
        const from = m[1] === '*' ? field.min : number(m[2]);
        let to = m[1] === '*' ? field.max : number(m[3] ?? m[2]);
        // As Vixie cron: "5/10" counts from 5 to the end of the range.
        if (m[1] !== '*' && m[3] === undefined && m[4] !== undefined) {
            to = field.max;
        }
        if (!(from >= field.min && to <= field.max && from <= to) || step < 1) {
            return null;
        }
        for (let v = from; v <= to; v += step) {
            values.add(v);
        }
    }
    return values;
};

/**
 * Split the command of a job at the first "%": the rest is its standard input.
 *
 * @param {string} text
 * @returns {{command: string, input: string}}
 */
const splitCommand = (text) => {
    const parts = text.split(/(?<!\\)%/).map((p) => p.replace(/\\%/g, '%'));
    return {command: parts[0], input: parts.length > 1 ? `${parts.slice(1).join('\n')}\n` : ''};
};

/**
 * Read a crontab.
 *
 * @param {string} text
 * @param {boolean} [system=false] a system crontab: the user name stands between the schedule and the command
 * @returns {{jobs: Object[], env: Object, error: {line: number, message: string}|null}} wrong lines are left out of jobs,
 *     error describes the first of them
 */
export const parseCrontab = (text, system = false) => {
    const jobs = [];
    const env = {};
    let error = null;
    String(text).split('\n').forEach((raw, i) => {
        const line = raw.trim();
        if (line === '' || line.startsWith('#')) {
            return;
        }
        const fail = (message) => {
            error = error || {line: i + 1, message};
        };
        const variable = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
        if (variable) {
            env[variable[1]] = variable[2].replace(/^(["'])(.*)\1$/, '$2');
            return;
        }
        let schedule = line;
        const shortcut = /^(@[a-z]+)\s+(.*)$/.exec(line);
        if (line.startsWith('@')) {
            if (!shortcut || !Object.prototype.hasOwnProperty.call(SHORTCUTS, shortcut[1])) {
                fail('bad time specifier');
                return;
            }
            if (SHORTCUTS[shortcut[1]] === null) {
                return;
            }
            schedule = `${SHORTCUTS[shortcut[1]]} ${shortcut[2]}`;
        }
        const words = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)(?:\s+(.*))?$/.exec(schedule);
        const parts = words ? words.slice(1, 6) : schedule.split(/\s+/);
        const sets = [];
        for (let k = 0; k < FIELDS.length; k++) {
            const set = parts[k] === undefined ? null : parseField(parts[k], FIELDS[k]);
            if (!set) {
                fail(FIELDS[k].error);
                return;
            }
            sets.push(set);
        }
        let command = words ? words[6] : undefined;
        let user = null;
        if (system && command) {
            [, user, command] = /^(\S+)(?:\s+(.*))?$/.exec(command);
        }
        if (!command) {
            fail('bad command');
            return;
        }
        if (sets[4].has(7)) {
            sets[4].add(0);
        }
        jobs.push(Object.assign({sets, user, anyDay: parts[2].startsWith('*'), anyWeekday: parts[4].startsWith('*'), text: command},
            splitCommand(command)));
    });
    return {jobs, env, error};
};

/**
 * Does a job start in the minute of a time?
 *
 * @param {Object} job
 * @param {number} seconds Unix time
 * @returns {boolean}
 */
export const isDue = (job, seconds) => {
    const d = new Date(seconds * 1000);
    const [minute, hour, day, month, weekday] = job.sets;
    if (!minute.has(d.getUTCMinutes()) || !hour.has(d.getUTCHours()) || !month.has(d.getUTCMonth() + 1)) {
        return false;
    }
    const byDay = day.has(d.getUTCDate());
    const byWeekday = weekday.has(d.getUTCDay());
    // With both fields restricted, either of them is enough.
    return job.anyDay || job.anyWeekday ? byDay && byWeekday : byDay || byWeekday;
};

/**
 * Run a function as root.
 *
 * @param {Object} sh
 * @param {Function} fn
 * @returns {*}
 */
const asRoot = (sh, fn) => {
    const saved = [sh.vfs.uid, sh.vfs.gid];
    sh.vfs.uid = 0;
    sh.vfs.gid = 0;
    try {
        return fn();
    } finally {
        [sh.vfs.uid, sh.vfs.gid] = saved;
    }
};

/**
 * The crontab of a user.
 *
 * @param {Object} sh
 * @param {string} user
 * @returns {string|null}
 */
const read = (sh, user) => asRoot(sh, () => {
    const path = `${CRON_DIR}/${user}`;
    if (!sh.vfs.exists(path, '/')) {
        return null;
    }
    const node = sh.vfs.get(path, '/');
    return node.type === 'file' ? node.content : null;
});

/**
 * Create the directory of the crontabs.
 *
 * @param {Object} sh
 */
const makeDirectory = (sh) => asRoot(sh, () => {
    let path = '';
    for (const part of CRON_DIR.split('/').filter(Boolean)) {
        path += `/${part}`;
        if (!sh.vfs.exists(path, '/')) {
            const node = sh.vfs.mkdir(path, '/', 0o755);
            if (path === CRON_DIR) {
                node.mode = 0o1730;
            }
        }
    }
});

/**
 * Run one job of a user in its own shell.
 *
 * @param {Object} sh
 * @param {string} user
 * @param {Object} job
 * @param {Object} env variables of the crontab
 */
const start = (sh, user, job, env) => {
    sh.services.log('cron', `(${user}) CMD (${job.text})`, {ident: 'CRON', pid: sh.services.nextPid()});
    const saved = {uid: sh.vfs.uid, gid: sh.vfs.gid, groups: sh.vfs.groups, sudoUser: sh.sudoUser, status: sh.status};
    const home = sh.users[user].home;
    sh.becomeUser(user);
    sh.sudoUser = user === sh.user ? null : user;
    sh.steps = 0;
    const sink = {kind: 'pipe', buf: ''};
    try {
        sh.subshell(() => {
            sh.env = Object.assign({HOME: home, LOGNAME: user, USER: user, PATH: '/usr/bin:/bin', SHELL: '/bin/sh'}, env,
                {PWD: home});
            sh.exported = new Set(Object.keys(sh.env));
            sh.functions = {};
            sh.aliases = {};
            sh.positional = [];
            sh.options = {};
            sh.cwd = home;
            sh.scriptName = 'sh';
            sh.interactive = false;
            return sh.runText(job.command, job.input, {'1': sink, '2': sink}).status;
        });
    } catch (e) {
        // A job that never ends or stops the shell does not stop the terminal of the student.
        if (!sh.isControlFlow(e)) {
            throw e;
        }
    } finally {
        sh.vfs.uid = saved.uid;
        sh.vfs.gid = saved.gid;
        sh.vfs.groups = saved.groups;
        sh.sudoUser = saved.sudoUser;
        sh.status = saved.status;
        sh.steps = 0;
    }
};

/**
 * Create /etc/crontab and /etc/cron.d (as root).
 *
 * @param {Object} sh
 */
export const setupCron = (sh) => asRoot(sh, () => {
    if (!sh.vfs.exists(SYSTEM_CRON_DIR, '/')) {
        sh.vfs.mkdir(SYSTEM_CRON_DIR, '/', 0o755);
    }
    if (!sh.vfs.exists(SYSTEM_CRONTAB, '/')) {
        const node = sh.vfs.writeFile(SYSTEM_CRONTAB, '/', '');
        node.mode = 0o644;
        sh.vfs.setSystemContent(node, SYSTEM_TEMPLATE);
    }
});

/**
 * The system crontabs that cron reads. As Debian's cron, a file of /etc/cron.d counts only when its name has no other
 * characters than letters, digits, "_" and "-"; every file must belong to root and be writable by nobody else.
 *
 * @param {Object} sh
 * @returns {{path: string, text: string}[]}
 */
const systemTables = (sh) => asRoot(sh, () => {
    const paths = [SYSTEM_CRONTAB];
    if (sh.vfs.exists(SYSTEM_CRON_DIR, '/') && sh.vfs.get(SYSTEM_CRON_DIR, '/').type === 'dir') {
        const names = sh.vfs.entries(sh.vfs.get(SYSTEM_CRON_DIR, '/')).map(([n]) => n).filter((n) => /^[A-Za-z0-9_-]+$/.test(n));
        paths.push(...names.map((n) => `${SYSTEM_CRON_DIR}/${n}`));
    }
    return paths.filter((path) => sh.vfs.exists(path, '/')).map((path) => ({path, node: sh.vfs.get(path, '/')}))
        // Digits 2, 3, 6 and 7 allow writing: the group is the second digit from the end, others the last one.
        .filter(({node}) => node.type === 'file' && node.uid === 0 && !/[2367].$|[2367]$/.test(node.mode.toString(8)))
        .map(({path, node}) => ({path, text: node.content}));
});

/**
 * The jobs of every crontab with the user that runs them. A wrong line of a system crontab is written to the journal,
 * once for every version of the file.
 *
 * @param {Object} sh
 * @returns {{user: string, job: Object, env: Object}[]}
 */
const allJobs = (sh) => {
    const list = [];
    for (const user of Object.keys(sh.users).sort()) {
        const text = read(sh, user);
        if (text !== null) {
            const {jobs, env} = parseCrontab(text);
            jobs.forEach((job) => list.push({user, job, env}));
        }
    }
    for (const {path, text} of systemTables(sh)) {
        const {jobs, env, error} = parseCrontab(text, true);
        const unknown = jobs.find((job) => !sh.users[job.user]);
        const problem = error ? `${error.message} in ${path}, line ${error.line}`
            : unknown && `unknown user ${unknown.user} in ${path}`;
        if (problem && sh.cronReported.get(path) !== text) {
            sh.cronReported.set(path, text);
            sh.services.log('cron', `(*system*) ERROR (${problem})`, {ident: 'cron', pid: sh.services.nextPid()});
        }
        jobs.filter((job) => sh.users[job.user]).forEach((job) => list.push({user: job.user, job, env}));
    }
    return list;
};

/**
 * Start the jobs of the current minute.
 *
 * @param {Object} sh
 */
export const runDueJobs = (sh) => {
    if (sh.services.units.cron.state !== 'active') {
        return;
    }
    const interactive = sh.interactive;
    for (const {user, job, env} of allJobs(sh).filter((e) => isDue(e.job, sh.clock)).slice(0, MAX_JOBS)) {
        start(sh, user, job, env);
    }
    sh.interactive = interactive;
};

/**
 * The message of a crontab that cannot be installed, or null.
 *
 * @param {string} path
 * @param {string} content
 * @returns {string|null}
 */
export const crontabError = (path, content) => {
    if (!path.startsWith(`${CRON_DIR}/`)) {
        return null;
    }
    const {error} = parseCrontab(content);
    return error ? `crontab: line ${error.line}: ${error.message}; errors in crontab file, can't install.` : null;
};

const crontab = (ctx) => {
    const sh = ctx.shell;
    const me = sh.userName(ctx.vfs.uid);
    let user = me;
    let action = null;
    const files = [];
    for (let i = 0; i < ctx.args.length; i++) {
        const a = ctx.args[i];
        if (a === '-u') {
            user = ctx.args[++i];
        } else if (a === '-l' || a === '-e' || a === '-r') {
            action = a;
        } else if (a === '-' || !a.startsWith('-')) {
            files.push(a);
        } else {
            ctx.err(`crontab: invalid option -- '${a.slice(1)}'\n`);
            return 1;
        }
    }
    if ((!action && files.length !== 1) || (action && files.length)) {
        ctx.err('crontab: usage error: file name must be specified for replace\n' +
            'usage:\tcrontab [-u user] file\n\tcrontab [ -u user ] { -e | -l | -r }\n');
        return 1;
    }
    if (user !== me && ctx.vfs.uid !== 0) {
        ctx.err('must be privileged to use -u\n');
        return 1;
    }
    if (!user || !sh.users[user]) {
        ctx.err(`crontab:  user \`${user ?? ''}' unknown\n`);
        return 1;
    }
    const path = `${CRON_DIR}/${user}`;
    const old = read(sh, user);
    if (action === '-l' || action === '-r') {
        if (old === null) {
            ctx.err(`no crontab for ${user}\n`);
            return 1;
        }
        if (action === '-l') {
            ctx.out(old);
        } else {
            asRoot(sh, () => sh.vfs.unlink(path, '/'));
        }
        return 0;
    }
    if (action === '-e') {
        if (!sh.tty) {
            ctx.err(`crontab: ${sh.t('msg_editor_terminal')}\n`);
            return 1;
        }
        if (old === null) {
            ctx.err(`no crontab for ${user} - using an empty one\n`);
        }
        makeDirectory(sh);
        sh.pendingEdit = {path, content: old ?? TEMPLATE, readonly: false, name: `crontab (${user})`, uid: 0};
        return 0;
    }
    const name = files[0];
    let text;
    if (name === '-') {
        text = ctx.stdin;
    } else {
        try {
            text = ctx.vfs.readFile(name, sh.cwd);
        } catch (e) {
            if (!(e instanceof FsError)) {
                throw e;
            }
            ctx.err(`${name}: ${ERRORS[e.code]}\n`);
            return 1;
        }
    }
    if (text !== '' && !text.endsWith('\n')) {
        text += '\n';
    }
    const {error} = parseCrontab(text);
    if (error) {
        ctx.err(`"${name}":${error.line}: ${error.message}\nerrors in crontab file, can't install.\n`);
        return 1;
    }
    makeDirectory(sh);
    asRoot(sh, () => {
        sh.vfs.writeFile(path, '/', text);
    });
    return 0;
};

export const cronCommands = {crontab};
