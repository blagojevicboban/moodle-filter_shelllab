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
 * The shell: expands words, runs pipelines, compound commands, functions and scripts with redirections, keeps the
 * environment, history, exit status and the virtual clock, and counts steps so that no command line can run forever.
 *
 * @module     filter_shelllab/engine/shell-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, max-depth, no-loop-func */

import {Vfs, FsError, ERRORS, normalizePath, compareBytes} from './vfs-lazy';
import {parse, ParseError, heredocParts, RESERVED} from './parser-lazy';
import {evaluate, ArithError} from './arith-lazy';
import {fsCommands} from './builtins_fs-lazy';
import {fs2Commands} from './builtins_fs2-lazy';
import {textCommands} from './builtins_text-lazy';
import {text2Commands} from './builtins_text2-lazy';
import {sed} from './sed-lazy';
import {awk} from './awk-lazy';
import {tar} from './tar-lazy';
import {bc} from './bc-lazy';
import {aclCommands} from './builtins_acl-lazy';
import {aclSummary} from './acl-lazy';
import {quotaCommands} from './builtins_quota-lazy';
import {hashCommands} from './builtins_hash-lazy';
import {dumpCommands} from './builtins_dump-lazy';
import {opensslCommands} from './builtins_openssl-lazy';
import {gpgCommands} from './builtins_gpg-lazy';
import {rsync} from './rsync-lazy';
import {Services, serviceCommands} from './services-lazy';
import {Disks, diskCommands} from './disks-lazy';
import {Packages, aptCommands, programCommand} from './apt-lazy';
import {crontabError, cronCommands, runDueJobs, setupCron} from './cron-lazy';
import {machineCommands} from './builtins_machine-lazy';
import {userCommands, syncAccounts} from './builtins_users-lazy';
import {sysCommands} from './builtins_sys-lazy';
import {shellBuiltins} from './builtins_shell-lazy';
import {printfBuiltin} from './printf-lazy';
import {setupSudoers, sudoCommands, visudoError} from './builtins_sudo-lazy';
import {condEval} from './cond-lazy';
import {globRegex, braceExpand} from './glob-lazy';

export {globRegex};
import {gitCommand} from './git_engine-lazy';
import {ghCommands} from './builtins_gh-lazy';
import {githubHooks} from './github-lazy';

/** Seconds the virtual clock moves for every command line. */
export const CLOCK_STEP = 60;
/** 2026-01-01 00:00:00 UTC. */
export const DEFAULT_CLOCK = 1767225600;
export const DEFAULT_STEPS = 100000;
/** The line that Ctrl+C sends to an interactive program. */
export const INTERRUPT = '\x03';
/** Largest output of one command line in characters. */
export const MAX_OUTPUT = 1048576;
/** Deepest function call or script nesting. */
export const MAX_DEPTH = 200;

/** Thrown to stop a command line (step limit, output limit, exit). */
export class StopError extends Error {
    /**
     * @param {string} reason steps, output, depth or exit
     * @param {number} [code]
     */
    constructor(reason, code = 1) {
        super(reason);
        this.reason = reason;
        this.code = code;
    }
}

/** Signal of break and continue. */
export class LoopSignal extends Error {
    /**
     * @param {string} kind break or continue
     * @param {number} levels
     */
    constructor(kind, levels) {
        super(kind);
        this.kind = kind;
        this.levels = levels;
    }
}

/** Signal of return from a function or a sourced file. */
export class ReturnSignal extends Error {
    /**
     * @param {number} code
     */
    constructor(code) {
        super('return');
        this.code = code;
    }
}

/** An expansion error (bad substitution, ${x:?}, arithmetic). */
export class ExpandError extends Error {}

/** Input of a command: a text that commands read from the current position. */
export class Reader {
    /**
     * @param {string} text
     */
    constructor(text) {
        this.text = text;
        this.pos = 0;
    }

    /**
     * Everything not read yet.
     *
     * @returns {string}
     */
    rest() {
        const s = this.text.slice(this.pos);
        this.pos = this.text.length;
        return s;
    }

    /**
     * The next line with its newline, or null at the end.
     *
     * @returns {string|null}
     */
    line() {
        if (this.pos >= this.text.length) {
            return null;
        }
        const nl = this.text.indexOf('\n', this.pos);
        const end = nl < 0 ? this.text.length : nl + 1;
        const s = this.text.slice(this.pos, end);
        this.pos = end;
        return s;
    }
}

/**
 * Quote an argument the way set -x prints it.
 *
 * @param {string} a
 * @returns {string}
 */
const xtraceQuote = (a) => (/^[A-Za-z0-9_./=:,@%+^-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`);

/**
 * Split a value on IFS.
 *
 * @param {string} v
 * @param {string} ifs
 * @returns {{fields: string[], lead: boolean, trail: boolean}}
 */
export const splitIFS = (v, ifs) => {
    const ws = new Set([...ifs].filter((c) => c === ' ' || c === '\t' || c === '\n'));
    const nws = new Set([...ifs].filter((c) => !ws.has(c)));
    const fields = [];
    let i = 0;
    let lead = false;
    while (i < v.length && ws.has(v[i])) {
        i++;
        lead = true;
    }
    let cur = '';
    let trail = false;
    let started = false;
    while (i < v.length) {
        const ch = v[i];
        if (ws.has(ch) || nws.has(ch)) {
            let j = i;
            while (j < v.length && ws.has(v[j])) {
                j++;
            }
            if (j < v.length && nws.has(v[j])) {
                j++;
                while (j < v.length && ws.has(v[j])) {
                    j++;
                }
            }
            fields.push(cur);
            cur = '';
            started = false;
            i = j;
            trail = i >= v.length;
            continue;
        }
        cur += ch;
        started = true;
        i++;
    }
    if (started) {
        fields.push(cur);
        trail = false;
    }
    return {fields, lead, trail};
};

/** The shell. */
export class Shell {
    /**
     * @param {Object} [options]
     * @param {Vfs} [options.vfs]
     * @param {string} [options.user=student]
     * @param {string} [options.hostname=lab01]
     * @param {string} [options.cwd] defaults to the home directory
     * @param {number} [options.clock] start of the virtual clock in seconds
     * @param {Object} [options.limits] steps, files, bytes, fileBytes
     * @param {boolean} [options.tty=false] output goes to a terminal (ls columns and colours, git decorations)
     * @param {boolean} [options.interactive=false] aliases, $- and messages of an interactive bash
     * @param {Function} [options.t] translator of ShellLab's own messages: (key, a) => text
     */
    constructor(options = {}) {
        this.clock = options.clock ?? DEFAULT_CLOCK;
        this.limits = Object.assign({steps: DEFAULT_STEPS}, options.limits || {});
        this.vfs = options.vfs || new Vfs({limits: this.limits, now: () => this.clock});
        this.users = {
            root: {uid: 0, gid: 0, home: '/root', shell: '/bin/bash', groups: []},
            nobody: {uid: 65534, gid: 65534, home: '/nonexistent', shell: '/usr/sbin/nologin', groups: []},
        };
        this.groups = {root: 0, nogroup: 65534};
        this.user = options.user || 'student';
        // The account of the login; su changes this.user, and exit goes back through userStack.
        this.login = this.user;
        this.userStack = [];
        this.hostname = options.hostname || 'lab01';
        this.tty = !!options.tty;
        this.interactive = !!options.interactive;
        this.columns = options.columns || 80;
        this.t = options.t || ((key) => key);
        this.history = [];
        this.status = 0;
        this.lines = 0;
        this.repos = new Map();
        this.functions = {};
        this.positional = [];
        this.argv0 = 'bash';
        this.scopes = [];
        this.depth = 0;
        this.options = {errexit: false, nounset: false, xtrace: false, pipefail: false, noclobber: false};
        this.suppressErrexit = 0;
        this.scriptName = null;
        this.lineno = 1;
        this.edits = [];
        /** An interactive program (fdisk) that receives the next lines, or null. */
        this.session = null;
        this.builtinTable = Object.assign(shellBuiltins(this), {printf: printfBuiltin(this)});
        this.commands = Object.assign({}, fsCommands, fs2Commands, textCommands, text2Commands, sysCommands, userCommands,
            aclCommands, quotaCommands, hashCommands, dumpCommands,
            opensslCommands, gpgCommands,
            serviceCommands, diskCommands, aptCommands, cronCommands, sudoCommands,
            machineCommands, ghCommands, {git: gitCommand, sed, awk, gawk: awk, tar, bc, rsync});
        this.gitHooks = githubHooks;
        this.setupSystem();
        this.packages = new Packages(this);
        const home = this.users[this.user].home;
        this.cwd = options.cwd ? normalizePath(options.cwd) : home;
        this.env = {
            HOME: home, USER: this.user, LOGNAME: this.user, SHELL: '/bin/bash', PATH: '/usr/local/bin:/usr/bin:/bin',
            PWD: this.cwd, HOSTNAME: this.hostname, LANG: 'C.UTF-8',
        };
        if (this.interactive) {
            this.env.TERM = 'xterm-256color';
        }
        this.exported = new Set(Object.keys(this.env));
        this.aliases = this.interactive ? {
            ls: 'ls --color=auto', grep: 'grep --color=auto', ll: 'ls -alF', la: 'ls -A', l: 'ls -CF',
        } : {};
        this.cur = {fds: {'1': {kind: 'term', fd: 1}, '2': {kind: 'term', fd: 2}}, reader: new Reader('')};
    }

    /**
     * Create the standard directories and the user.
     */
    setupSystem() {
        const vfs = this.vfs;
        vfs.uid = 0;
        vfs.gid = 0;
        for (const dir of ['/bin', '/etc', '/home', '/root', '/tmp', '/usr', '/usr/bin', '/usr/local', '/usr/local/bin', '/var',
            '/var/log']) {
            if (!vfs.exists(dir, '/')) {
                vfs.mkdir(dir, '/', 0o755);
            }
        }
        if (!vfs.exists('/dev', '/')) {
            vfs.mkdir('/dev', '/', 0o755);
            const devnull = vfs.writeFile('/dev/null', '/', '');
            devnull.mode = 0o666;
            devnull.device = 'null';
        }
        vfs.get('/root', '/').mode = 0o700;
        vfs.get('/tmp', '/').mode = 0o1777;
        if (this.user !== 'root') {
            this.addUser(this.user, 1000);
        }
        syncAccounts(this);
        setupSudoers(this);
        setupCron(this);
        /** The versions of the system crontabs whose errors are already in the journal. */
        this.cronReported = new Map();
        this.becomeUser(this.user);
        this.services = new Services(this);
        this.disks = new Disks(this);
        this.disks.install();
    }

    /**
     * Write /etc/passwd and /etc/group after accounts changed.
     */
    syncAccounts() {
        syncAccounts(this);
    }

    /**
     * Make the file system act as a user.
     *
     * @param {string} name
     */
    becomeUser(name) {
        const u = this.users[name];
        this.vfs.uid = u.uid;
        this.vfs.gid = u.gid;
        this.vfs.groups = (u.groups || []).map((g) => this.groups[g]).filter((g) => g !== undefined);
    }

    /**
     * Add a user with a home directory.
     *
     * @param {string} name
     * @param {number} uid
     * @param {Object} [options]
     * @param {boolean} [options.home=true] create the home directory
     * @param {string} [options.shell]
     */
    addUser(name, uid, options = {}) {
        const home = `/home/${name}`;
        this.users[name] = {uid, gid: uid, home, shell: options.shell || '/bin/bash', groups: []};
        if (this.groups[name] === undefined) {
            this.groups[name] = uid;
        }
        if (options.home !== false && !this.vfs.exists(home, '/')) {
            const saved = [this.vfs.uid, this.vfs.gid];
            this.vfs.uid = 0;
            const node = this.vfs.mkdir(home, '/', 0o750);
            node.uid = uid;
            node.gid = uid;
            [this.vfs.uid, this.vfs.gid] = saved;
        }
        syncAccounts(this);
    }

    /**
     * Name of a user id.
     *
     * @param {number} uid
     * @returns {string}
     */
    userName(uid) {
        const found = Object.keys(this.users).find((n) => this.users[n].uid === uid);
        return found ?? String(uid);
    }

    /**
     * Name of a group id.
     *
     * @param {number} gid
     * @returns {string}
     */
    groupName(gid) {
        const found = Object.keys(this.groups).find((n) => this.groups[n] === gid);
        return found ?? String(gid);
    }

    /**
     * Prefix of the shell's own error messages: "bash: " in the terminal, "script.sh: line 3: " in a script.
     *
     * @returns {string}
     */
    prefix() {
        if (this.scriptName) {
            return `${this.scriptName}: line ${this.lineno}: `;
        }
        return this.interactive ? 'bash: ' : `bash: line ${this.lineno}: `;
    }

    /**
     * Run one command line.
     *
     * @param {string} line
     * @returns {{chunks: Array<{fd: number, text: string}>, out: string, err: string, code: number, incomplete?: boolean,
     *     exited?: boolean, clear?: boolean, edit?: Object}}
     */
    run(line) {
        const chunks = [];
        const write = (fd, text) => {
            if (text === '') {
                return;
            }
            this.outputSize += text.length;
            if (this.outputSize > MAX_OUTPUT) {
                throw new StopError('output');
            }
            const last = chunks[chunks.length - 1];
            if (last && last.fd === fd) {
                last.text += text;
            } else {
                chunks.push({fd, text});
            }
        };
        this.outputSize = 0;
        this.pendingEdit = null;
        this.clearScreen = false;
        if (this.session) {
            return this.runSession(line, chunks, write);
        }
        let tree;
        try {
            tree = parse(line, {aliases: this.aliases});
        } catch (e) {
            if (e instanceof ParseError) {
                if (e.incomplete) {
                    return {chunks: [], out: '', err: '', code: this.status, incomplete: true};
                }
                if (line.trim() !== '') {
                    this.history.push(line);
                    this.lines++;
                    this.clock += CLOCK_STEP;
                }
                this.lineno = e.line;
                write(2, `${this.prefix()}${e.message}\n`);
                if (!this.interactive) {
                    // Bash reading a script also prints the line with the error.
                    write(2, `${this.prefix()}\`${line.split('\n')[e.line - 1] ?? ''}'\n`);
                }
                this.status = 2;
                return this.result(chunks);
            }
            throw e;
        }
        if (line.trim() === '') {
            return this.result(chunks);
        }
        // Every entered line moves the clock: clock = startClock + 60 * history length (the verifier checks this).
        this.history.push(line);
        this.lines++;
        this.clock += CLOCK_STEP;
        this.minute();
        const term = {'1': {kind: 'term', fd: 1}, '2': {kind: 'term', fd: 2}};
        this.termWrite = write;
        let exited = false;
        try {
            const input = new Reader('');
            input.terminal = true;
            this.runList(tree, term, input);
        } catch (e) {
            if (e instanceof StopError) {
                if (e.reason === 'steps') {
                    write(2, `shelllab: ${this.t('msg_steps', this.limits.steps)}\n`);
                    this.status = 130;
                } else if (e.reason === 'output') {
                    chunks.push({fd: 2, text: `shelllab: ${this.t('msg_output')}\n`});
                    this.status = 1;
                } else if (e.reason === 'depth') {
                    write(2, `shelllab: ${this.t('msg_depth', MAX_DEPTH)}\n`);
                    this.status = 1;
                } else if (e.reason === 'abort') {
                    // An expansion error discards the rest of the command line, as in bash.
                    this.status = e.code;
                } else {
                    this.status = e.code;
                    exited = true;
                }
            } else if (e instanceof LoopSignal) {
                this.status = 0;
            } else if (e instanceof ReturnSignal) {
                write(2, `${this.prefix()}return: can only \`return' from a function or sourced script\n`);
                this.status = 1;
            } else {
                throw e;
            }
        }
        this.depth = 0;
        this.scopes = [];
        this.suppressErrexit = 0;
        this.becomeUser(this.user);
        const r = this.result(chunks);
        if (exited) {
            r.exited = true;
        }
        if (this.clearScreen) {
            r.clear = true;
        }
        if (this.pendingEdit) {
            r.edit = this.pendingEdit;
        }
        return r;
    }

    /**
     * A new minute of the virtual clock: the jobs of cron run before the line of the student.
     */
    minute() {
        runDueJobs(this);
        this.steps = 0;
        this.outputSize = 0;
        this.pendingEdit = null;
        this.clearScreen = false;
    }

    /**
     * Is the exception one that only ends the commands that are running (exit, a limit, break, return)?
     *
     * @param {Error} e
     * @returns {boolean}
     */
    isControlFlow(e) {
        return e instanceof StopError || e instanceof LoopSignal || e instanceof ReturnSignal;
    }

    /**
     * Give a line to the interactive program. Every line, an empty one too, goes into the history, so that a saved
     * attempt replays the same answers; Ctrl+C ends the program.
     *
     * @param {string} line
     * @param {Array} chunks
     * @param {Function} write (fd, text)
     * @returns {Object} the result of run()
     */
    runSession(line, chunks, write) {
        this.history.push(line);
        this.lines++;
        this.clock += CLOCK_STEP;
        this.minute();
        if (line === INTERRUPT) {
            this.session = null;
            this.status = 130;
            return this.result(chunks);
        }
        const user = [this.vfs.uid, this.vfs.gid];
        const next = this.session.input(line, (text) => write(1, text));
        [this.vfs.uid, this.vfs.gid] = user;
        if (next.done) {
            this.session = null;
            this.status = next.code;
        }
        return this.result(chunks);
    }

    /**
     * The result of run().
     *
     * @param {Array} chunks
     * @returns {Object}
     */
    result(chunks) {
        return {
            chunks,
            out: chunks.filter((c) => c.fd === 1).map((c) => c.text).join(''),
            err: chunks.filter((c) => c.fd === 2).map((c) => c.text).join(''),
            code: this.status,
        };
    }

    /**
     * A StopError (for modules that cannot import the shell).
     *
     * @param {string} reason
     * @param {number} code
     * @returns {StopError}
     */
    stop(reason, code) {
        return new StopError(reason, code);
    }

    /**
     * A break or continue signal.
     *
     * @param {string} kind
     * @param {number} levels
     * @returns {LoopSignal}
     */
    loopSignal(kind, levels) {
        return new LoopSignal(kind, levels);
    }

    /**
     * A return signal.
     *
     * @param {number} code
     * @returns {ReturnSignal}
     */
    returnSignal(code) {
        return new ReturnSignal(code);
    }

    /**
     * Count steps; stop the command line when the budget is used up.
     *
     * @param {number} [n=1] number of steps
     */
    step(n = 1) {
        this.steps += n;
        if (this.steps > this.limits.steps) {
            throw new StopError('steps');
        }
    }

    /**
     * Run a list of and-or chains.
     *
     * @param {Object} list
     * @param {Object} fds
     * @param {Reader} reader
     */
    runList(list, fds, reader) {
        for (const item of list.items) {
            this.runAndOr(item.node, fds, reader);
        }
    }

    /**
     * Run a && / || chain.
     *
     * @param {Object} node
     * @param {Object} fds
     * @param {Reader} reader
     */
    runAndOr(node, fds, reader) {
        const all = [{op: null, pipeline: node.first}, ...node.rest];
        for (let i = 0; i < all.length; i++) {
            const {op, pipeline} = all[i];
            if (op && (op === '&&') !== (this.status === 0)) {
                continue;
            }
            const last = i === all.length - 1;
            if (!last) {
                this.suppressErrexit++;
            }
            try {
                this.runPipeline(pipeline, fds, reader);
            } finally {
                if (!last) {
                    this.suppressErrexit--;
                }
            }
            if (last && this.options.errexit && this.status !== 0 && !this.suppressErrexit && !pipeline.bang) {
                throw new StopError('exit', this.status);
            }
        }
    }

    /**
     * Run a pipeline: every command after the first reads the whole output of the previous one.
     *
     * @param {Object} node
     * @param {Object} fds
     * @param {Reader} reader
     */
    runPipeline(node, fds, reader) {
        const n = node.commands.length;
        if (node.bang) {
            this.suppressErrexit++;
        }
        try {
            if (n === 1) {
                this.status = this.runCommand(node.commands[0], fds, reader);
            } else {
                let input = reader;
                let failed = 0;
                for (let i = 0; i < n; i++) {
                    const last = i === n - 1;
                    const pipe = last ? null : {kind: 'pipe', buf: ''};
                    const cmdFds = last ? fds : Object.assign({}, fds, {'1': pipe});
                    const code = this.subshell(() => this.runCommand(node.commands[i], cmdFds, input));
                    this.status = code;
                    if (code !== 0) {
                        failed = code;
                    }
                    if (pipe) {
                        input = new Reader(pipe.buf);
                    }
                }
                if (this.options.pipefail && this.status === 0) {
                    this.status = failed;
                }
            }
        } finally {
            if (node.bang) {
                this.suppressErrexit--;
            }
        }
        if (node.bang) {
            this.status = this.status === 0 ? 1 : 0;
        }
    }

    /**
     * Run a block of code in a subshell: changes to variables, functions, the directory and options are undone.
     *
     * @param {Function} fn returns the exit status
     * @returns {number}
     */
    subshell(fn) {
        const saved = {
            env: Object.assign({}, this.env), exported: new Set(this.exported), functions: Object.assign({}, this.functions),
            positional: this.positional.slice(), argv0: this.argv0, cwd: this.cwd, aliases: Object.assign({}, this.aliases),
            options: Object.assign({}, this.options), umask: this.vfs.umask, scriptName: this.scriptName, scopes: this.scopes,
            depth: this.depth, suppress: this.suppressErrexit, lineno: this.lineno,
        };
        this.scopes = [];
        try {
            return fn();
        } catch (e) {
            if (e instanceof StopError && (e.reason === 'exit' || e.reason === 'abort')) {
                return e.code;
            }
            if (e instanceof LoopSignal) {
                return 0;
            }
            if (e instanceof ReturnSignal) {
                return e.code;
            }
            throw e;
        } finally {
            this.env = saved.env;
            this.exported = saved.exported;
            this.functions = saved.functions;
            this.positional = saved.positional;
            this.argv0 = saved.argv0;
            this.cwd = saved.cwd;
            this.aliases = saved.aliases;
            this.options = saved.options;
            this.vfs.umask = saved.umask;
            this.scriptName = saved.scriptName;
            this.scopes = saved.scopes;
            this.depth = saved.depth;
            this.suppressErrexit = saved.suppress;
            this.lineno = saved.lineno;
        }
    }

    /**
     * Run any command node.
     *
     * @param {Object} cmd
     * @param {Object} fds
     * @param {Reader} reader
     * @returns {number} exit status
     */
    runCommand(cmd, fds, reader) {
        if (cmd.line && cmd.type !== 'simple') {
            this.lineno = cmd.line;
        }
        if (cmd.type === 'simple') {
            return this.runSimple(cmd, fds, reader);
        }
        if (cmd.type === 'funcdef') {
            this.step();
            this.functions[cmd.name] = cmd.body;
            return 0;
        }
        this.step();
        const io = this.applyRedirs(cmd.redirs || [], fds, reader);
        if (!io) {
            return 1;
        }
        try {
            return this.runCompound(cmd, io.fds, io.reader);
        } catch (e) {
            throw this.expansionError(e, io.fds[2]);
        }
    }

    /**
     * Report an expansion error and turn it into an abort of the command line; other errors pass through.
     *
     * @param {Error} e
     * @param {Object} sink where the message goes
     * @returns {Error}
     */
    expansionError(e, sink) {
        if (e instanceof ExpandError) {
            this.emit(sink, `${this.prefix()}${e.message}\n`);
            return new StopError('abort', 1);
        }
        if (e instanceof ArithError) {
            this.emit(sink, `${this.prefix()}${e.expr}: ${e.message} (error token is "${e.token}")\n`);
            return new StopError('abort', 1);
        }
        return e;
    }

    /**
     * Run a compound command after its redirections.
     *
     * @param {Object} cmd
     * @param {Object} fds
     * @param {Reader} reader
     * @returns {number}
     */
    runCompound(cmd, fds, reader) {
        const loopBody = (body) => {
            try {
                this.runList(body, fds, reader);
                return null;
            } catch (e) {
                if (e instanceof LoopSignal) {
                    if (e.levels > 1) {
                        e.levels--;
                        throw e;
                    }
                    return e.kind;
                }
                throw e;
            }
        };
        const cond = (list) => {
            this.suppressErrexit++;
            try {
                this.runList(list, fds, reader);
            } finally {
                this.suppressErrexit--;
            }
            return this.status === 0;
        };
        switch (cmd.type) {
            case 'group':
                this.runList(cmd.body, fds, reader);
                return this.status;
            case 'subshell':
                return this.subshell(() => {
                    this.runList(cmd.body, fds, reader);
                    return this.status;
                });
            case 'if':
                for (const clause of cmd.clauses) {
                    if (cond(clause.cond)) {
                        this.runList(clause.body, fds, reader);
                        return this.status;
                    }
                }
                if (cmd.elseBody) {
                    this.runList(cmd.elseBody, fds, reader);
                    return this.status;
                }
                return 0;
            case 'while': {
                let last = 0;
                for (;;) {
                    this.step();
                    if (cond(cmd.cond) === cmd.until) {
                        break;
                    }
                    const signal = loopBody(cmd.body);
                    last = this.status;
                    if (signal === 'break') {
                        break;
                    }
                }
                return last;
            }
            case 'for': {
                let values;
                this.cur = {fds, reader};
                if (cmd.words === null) {
                    values = this.positional.slice();
                } else {
                    values = [];
                    for (const w of cmd.words) {
                        values.push(...this.expandWord(w));
                    }
                }
                let last = 0;
                for (const v of values) {
                    this.step();
                    this.setVar(cmd.name, v);
                    const signal = loopBody(cmd.body);
                    last = this.status;
                    if (signal === 'break') {
                        break;
                    }
                }
                return last;
            }
            case 'arithfor': {
                const run = (expr) => (expr.trim() === '' ? 1n : this.arith(expr));
                let last = 0;
                try {
                    run(cmd.init);
                    for (;;) {
                        this.step();
                        if (run(cmd.cond) === 0n) {
                            break;
                        }
                        const signal = loopBody(cmd.body);
                        last = this.status;
                        if (signal === 'break') {
                            break;
                        }
                        run(cmd.step);
                    }
                } catch (e) {
                    if (e instanceof ArithError) {
                        this.emit(fds[2], `${this.prefix()}((: ${e.expr}: ${e.message} (error token is "${e.token}")\n`);
                        return 1;
                    }
                    throw e;
                }
                return last;
            }
            case 'case': {
                this.cur = {fds, reader};
                const value = this.expandWord(cmd.word, false).join('');
                for (const item of cmd.items) {
                    for (const p of item.patterns) {
                        const chars = this.expandChars(p.parts);
                        if (globRegex(chars, false).test(value)) {
                            if (!item.body.items.length) {
                                return 0;
                            }
                            this.runList(item.body, fds, reader);
                            return this.status;
                        }
                    }
                }
                return 0;
            }
            case 'arith':
                this.cur = {fds, reader};
                try {
                    return this.arith(cmd.src) !== 0n ? 0 : 1;
                } catch (e) {
                    if (e instanceof ArithError) {
                        this.emit(fds[2], `${this.prefix()}((: ${e.expr}: ${e.message} (error token is "${e.token}")\n`);
                        return 1;
                    }
                    if (e instanceof ExpandError) {
                        this.emit(fds[2], `${this.prefix()}${e.message}\n`);
                        return 1;
                    }
                    throw e;
                }
            case 'cond':
                this.cur = {fds, reader};
                try {
                    return condEval(cmd.expr, this) ? 0 : 1;
                } catch (e) {
                    if (e instanceof ArithError) {
                        this.emit(fds[2], `${this.prefix()}${e.expr}: ${e.message} (error token is "${e.token}")\n`);
                        return 1;
                    }
                    if (e instanceof ExpandError) {
                        this.emit(fds[2], `${this.prefix()}${e.message}\n`);
                        return 1;
                    }
                    throw e;
                }
            default:
                return 0;
        }
    }

    /**
     * Evaluate an arithmetic expression after parameter expansion.
     *
     * @param {string} src
     * @returns {bigint}
     */
    arith(src) {
        const text = this.expandChars(heredocParts(src)).map((x) => x.c).join('');
        try {
            return evaluate(text, {
                get: (name) => this.param(name),
                set: (name, value) => this.setVar(name, value),
            });
        } catch (e) {
            if (e instanceof ArithError) {
                e.expr = text.trim();
            }
            throw e;
        }
    }

    /**
     * Apply redirections.
     *
     * @param {Array} redirs
     * @param {Object} parentFds
     * @param {Reader} parentReader
     * @returns {{fds: Object, reader: Reader}|null} null when a redirection failed (the message is written)
     */
    applyRedirs(redirs, parentFds, parentReader) {
        const fds = Object.assign({}, parentFds);
        let reader = parentReader;
        const errSink = () => fds[2];
        for (const r of redirs) {
            if (r.op === '<<' || r.op === '<<-') {
                const h = r.target.heredoc || {text: ''};
                const text = h.parts ? this.expandChars(h.parts).map((x) => x.c).join('') : h.text;
                if ((r.fd ?? 0) === 0) {
                    reader = new Reader(text);
                }
                continue;
            }
            if (r.op === '<<<') {
                const text = this.expandWord(r.target, false).join('');
                if ((r.fd ?? 0) === 0) {
                    reader = new Reader(`${text}\n`);
                }
                continue;
            }
            const fields = this.expandWord(r.target);
            if (fields.length !== 1) {
                this.emit(errSink(), `${this.prefix()}${r.target.raw}: ambiguous redirect\n`);
                return null;
            }
            const target = fields[0];
            try {
                if (r.op === '<') {
                    const fd = r.fd ?? 0;
                    const text = target === '/dev/null' ? '' : this.vfs.readFile(target, this.cwd);
                    if (fd === 0) {
                        reader = new Reader(text);
                    }
                } else if (r.op === '>&' || r.op === '<&') {
                    const fd = r.fd ?? (r.op === '>&' ? 1 : 0);
                    if (/^[0-9]+$/.test(target)) {
                        fds[fd] = fds[Number(target)];
                    } else if (target === '-') {
                        fds[fd] = null;
                    } else if (r.op === '>&' && r.fd === null) {
                        const sink = this.openFile(target, false);
                        fds[1] = sink;
                        fds[2] = sink;
                    } else {
                        this.emit(errSink(), `${this.prefix()}${target}: ambiguous redirect\n`);
                        return null;
                    }
                } else if (r.op === '&>' || r.op === '&>>') {
                    const sink = this.openFile(target, r.op === '&>>');
                    fds[1] = sink;
                    fds[2] = sink;
                } else {
                    const fd = r.fd ?? 1;
                    if (r.op === '>' && this.options.noclobber && this.vfs.exists(target, this.cwd)) {
                        this.emit(errSink(), `${this.prefix()}${target}: cannot overwrite existing file\n`);
                        return null;
                    }
                    fds[fd] = this.openFile(target, r.op === '>>');
                }
            } catch (e) {
                if (e instanceof FsError) {
                    this.emit(errSink(), `${this.prefix()}${target}: ${ERRORS[e.code] || e.code}\n`);
                    return null;
                }
                throw e;
            }
        }
        return {fds, reader};
    }

    /**
     * Write to a file descriptor sink.
     *
     * @param {Object} sink
     * @param {string} text
     */
    emit(sink, text) {
        if (!sink || text === '') {
            return;
        }
        if (sink.kind === 'term') {
            this.termWrite(sink.fd, text);
        } else if (sink.kind === 'pipe') {
            sink.buf += text;
            if (sink.buf.length > MAX_OUTPUT) {
                throw new StopError('output');
            }
        } else if (sink.kind === 'file') {
            this.vfs.setContent(sink.node, sink.node.content + text, sink.path);
        }
    }

    /**
     * Run a simple command.
     *
     * @param {Object} cmd
     * @param {Object} parentFds
     * @param {Reader} parentReader
     * @returns {number} exit status
     */
    runSimple(cmd, parentFds, parentReader) {
        this.step();
        this.lineno = cmd.line || this.lineno;
        this.cur = {fds: parentFds, reader: parentReader};
        this.subStatus = null;
        const errSink = () => parentFds[2];
        let argv;
        let assigns;
        try {
            argv = [];
            for (const w of cmd.words) {
                argv.push(...this.expandWord(w));
            }
            assigns = cmd.assigns.map((a) => {
                let value = this.expandWord(a.word, false).join('');
                if (a.append) {
                    value = this.param(a.name) + value;
                }
                return [a.name, value];
            });
        } catch (e) {
            throw this.expansionError(e, errSink());
        }
        const io = this.applyRedirs(cmd.redirs, parentFds, parentReader);
        if (!io) {
            return 1;
        }
        if (argv.length === 0) {
            if (this.options.xtrace && assigns.length) {
                this.emit(io.fds[2], `+ ${assigns.map(([k, v]) => `${k}=${xtraceQuote(v)}`).join(' ')}\n`);
            }
            for (const [k, v] of assigns) {
                if (this.readonlyVar(k, io.fds)) {
                    throw new StopError('abort', 1);
                }
                this.setVar(k, v);
            }
            return this.subStatus ?? 0;
        }
        return this.execArgv(argv, io.fds, io.reader, assigns);
    }

    /**
     * Is a variable read-only? Writes the error when it is.
     *
     * @param {string} name
     * @param {Object} fds
     * @returns {boolean}
     */
    readonlyVar(name, fds) {
        if (this.readonly && this.readonly.has(name)) {
            this.emit(fds[2], `${this.prefix()}${name}: readonly variable\n`);
            return true;
        }
        return false;
    }

    /**
     * Run a command by its arguments: function, builtin, command or script.
     *
     * @param {string[]} argv
     * @param {Object} fds
     * @param {Reader} reader
     * @param {Array} [assigns] NAME=value before the command
     * @returns {number}
     */
    execArgv(argv, fds, reader, assigns = []) {
        const name = argv[0];
        if (this.options.xtrace) {
            const words = assigns.map(([k, v]) => `${k}=${xtraceQuote(v)}`).concat(argv.map(xtraceQuote));
            this.emit(fds[2], `+ ${words.join(' ')}\n`);
        }
        let cached;
        const ctx = {
            name,
            args: argv.slice(1),
            reader,
            get stdin() {
                if (cached === undefined) {
                    cached = reader.rest();
                }
                return cached;
            },
            shell: this,
            vfs: this.vfs,
            fds,
            env: Object.assign({}, this.env, Object.fromEntries(assigns)),
            out: (text) => this.emit(fds[1], text),
            err: (text) => this.emit(fds[2], text),
        };
        const fn = this.functions[name];
        const builtin = this.builtinTable[name];
        if (fn || builtin) {
            // Assignments before a function or builtin last for the call only (special builtins excepted).
            const saved = assigns.map(([k]) => [k, this.env[k]]);
            for (const [k, v] of assigns) {
                this.env[k] = v;
            }
            try {
                if (fn) {
                    return this.callFunction(name, fn, argv.slice(1), fds, reader);
                }
                return this.guard(ctx, builtin);
            } finally {
                if (!['export', 'readonly', 'declare', 'local', 'eval', 'source', '.', ':', 'set'].includes(name) || fn) {
                    for (const [k, v] of saved) {
                        if (v === undefined) {
                            delete this.env[k];
                        } else {
                            this.env[k] = v;
                        }
                    }
                }
            }
        }
        const impl = this.commands[name];
        if (impl) {
            return this.guard(ctx, impl);
        }
        if (name.includes('/')) {
            const program = this.programAt(name);
            if (program) {
                ctx.name = program;
                return this.guard(ctx, this.commands[program]);
            }
            return this.runPath(name, argv.slice(1), fds, reader, true);
        }
        const found = this.findInPath(name);
        if (found) {
            return this.runPath(found, argv.slice(1), fds, reader, true, name);
        }
        const provider = this.interactive && !this.scriptName ? this.packages.provider(name) : null;
        ctx.err(provider ? `Command '${name}' not found, but can be installed with:\n` +
            `${this.vfs.uid === 0 ? '' : 'sudo '}apt install ${provider}\n` : `${this.prefix()}${name}: command not found\n`);
        return 127;
    }

    /**
     * Run a command implementation and turn file system quota errors into messages.
     *
     * @param {Object} ctx
     * @param {Function} impl
     * @returns {number}
     */
    guard(ctx, impl) {
        try {
            const code = impl(ctx);
            return typeof code === 'number' ? code : 0;
        } catch (e) {
            if (e instanceof FsError && e.code === 'EDQUOT') {
                ctx.err(this.quotaMessage(ctx.name, e));
                return 1;
            }
            throw e;
        }
    }

    /**
     * The message of a command stopped by a quota while writing its output.
     *
     * @param {string} name of the command
     * @param {FsError} error
     * @returns {string}
     */
    quotaMessage(name, error) {
        if (!error.userQuota) {
            return `${name}: ${this.t('msg_quota')}\n`;
        }
        const prefix = this.builtinTable[name] ? this.prefix() : '';
        return `${prefix}${name}: write error: ${ERRORS.EDQUOT}\n`;
    }

    /**
     * Call a shell function.
     *
     * @param {string} name
     * @param {Object} body
     * @param {string[]} args
     * @param {Object} fds
     * @param {Reader} reader
     * @returns {number}
     */
    callFunction(name, body, args, fds, reader) {
        if (this.depth >= MAX_DEPTH) {
            throw new StopError('depth');
        }
        const savedPositional = this.positional;
        this.positional = args.slice();
        this.depth++;
        this.scopes.push(new Map());
        try {
            return this.runCommand(body, fds, reader);
        } catch (e) {
            if (e instanceof ReturnSignal) {
                return e.code;
            }
            throw e;
        } finally {
            const scope = this.scopes.pop();
            for (const [k, old] of [...scope.entries()].reverse()) {
                if (old === undefined) {
                    delete this.env[k];
                } else {
                    this.env[k] = old;
                }
            }
            this.depth--;
            this.positional = savedPositional;
        }
    }

    /**
     * Executable file of a command name in PATH (files created by the student, e.g. in /usr/local/bin).
     *
     * @param {string} name
     * @returns {string|null}
     */
    findInPath(name) {
        for (const dir of (this.env.PATH || '').split(':')) {
            if (!dir) {
                continue;
            }
            const full = `${dir.replace(/\/$/, '')}/${name}`;
            try {
                const node = this.vfs.get(full, this.cwd);
                if (node.type === 'file' && this.vfs.can(node, 1)) {
                    return full;
                }
            } catch (e) {
                // Not in this directory.
            }
        }
        return null;
    }

    /**
     * The installed command that a path runs, when the file is the program of a package and may be executed.
     *
     * @param {string} path
     * @returns {string|null}
     */
    programAt(path) {
        try {
            const node = this.vfs.get(path, this.cwd);
            const command = node.type === 'file' && this.vfs.can(node, 1) ? programCommand(node.content) : null;
            return command && Object.prototype.hasOwnProperty.call(this.commands, command) ? command : null;
        } catch (e) {
            // The caller reports why the path cannot be run.
            return null;
        }
    }

    /**
     * Run a script given by its path.
     *
     * @param {string} path
     * @param {string[]} args
     * @param {Object} fds
     * @param {Reader} reader
     * @param {boolean} needExec the file must have the x permission (./script.sh)
     * @param {string} [shown] name for messages and $0
     * @returns {number}
     */
    runPath(path, args, fds, reader, needExec, shown) {
        let node;
        const label = shown ?? path;
        try {
            node = this.vfs.get(path, this.cwd);
        } catch (e) {
            if (e instanceof FsError) {
                this.emit(fds[2], `${this.prefix()}${label}: ${ERRORS[e.code] || e.code}\n`);
                return e.code === 'ENOENT' ? 127 : 126;
            }
            throw e;
        }
        if (node.type === 'dir') {
            this.emit(fds[2], `${this.prefix()}${label}: Is a directory\n`);
            return 126;
        }
        if ((needExec && !this.vfs.can(node, 1)) || !this.vfs.can(node, 4)) {
            this.emit(fds[2], `${this.prefix()}${label}: Permission denied\n`);
            return 126;
        }
        return this.runScript(node.content, path, args, fds, reader);
    }

    /**
     * Run script text in a child shell.
     *
     * @param {string} text
     * @param {string} name $0 and the prefix of messages
     * @param {string[]} args
     * @param {Object} fds
     * @param {Reader} reader
     * @returns {number}
     */
    runScript(text, name, args, fds, reader) {
        if (this.depth >= MAX_DEPTH) {
            throw new StopError('depth');
        }
        return this.subshell(() => {
            this.scriptName = name;
            this.argv0 = name;
            this.positional = args.slice();
            this.aliases = {};
            this.functions = {};
            this.depth++;
            const savedInteractive = this.interactive;
            this.interactive = false;
            try {
                let tree;
                try {
                    tree = parse(text, {script: true});
                } catch (e) {
                    if (e instanceof ParseError) {
                        this.lineno = e.line;
                        this.emit(fds[2], `${this.prefix()}${e.message}\n`);
                        if (!/unexpected end of file/.test(e.message)) {
                            const lineText = text.split('\n')[e.line - 1] ?? '';
                            this.emit(fds[2], `${this.prefix()}\`${lineText}'\n`);
                        }
                        return 2;
                    }
                    throw e;
                }
                for (const item of tree.items) {
                    try {
                        this.runAndOr(item.node, fds, reader);
                    } catch (e) {
                        if (!(e instanceof StopError && e.reason === 'abort')) {
                            throw e;
                        }
                        this.status = e.code;
                    }
                }
                return this.status;
            } finally {
                this.interactive = savedInteractive;
            }
        });
    }

    /**
     * Run a file in the current shell (source and .).
     *
     * @param {string} text
     * @param {string} name
     * @param {string[]} args
     * @param {Object} fds
     * @param {Reader} reader
     * @returns {number}
     */
    sourceText(text, name, args, fds, reader) {
        if (this.depth >= MAX_DEPTH) {
            throw new StopError('depth');
        }
        let tree;
        try {
            tree = parse(text, {script: true});
        } catch (e) {
            if (e instanceof ParseError) {
                this.emit(fds[2], `${name}: line ${e.line}: ${e.message}\n`);
                return 2;
            }
            throw e;
        }
        const savedPositional = this.positional;
        if (args.length) {
            this.positional = args.slice();
        }
        this.depth++;
        try {
            this.runList(tree, fds, reader);
            return this.status;
        } catch (e) {
            if (e instanceof ReturnSignal) {
                return e.code;
            }
            throw e;
        } finally {
            this.depth--;
            if (args.length) {
                this.positional = savedPositional;
            }
        }
    }

    /**
     * Open a file for an output redirection (truncated unless appending).
     *
     * @param {string} path
     * @param {boolean} append
     * @returns {Object} a file sink
     */
    openFile(path, append) {
        if (path === '/dev/null') {
            return null;
        }
        const node = this.vfs.writeFile(path, this.cwd, '', true);
        if (!append) {
            this.vfs.setContent(node, '', path);
        }
        return {kind: 'file', node, path};
    }

    /**
     * Set a variable (respecting local scopes).
     *
     * @param {string} name
     * @param {string} value
     */
    setVar(name, value) {
        this.env[name] = value;
    }

    /**
     * Make a variable local to the current function.
     *
     * @param {string} name
     */
    makeLocal(name) {
        const scope = this.scopes[this.scopes.length - 1];
        if (scope && !scope.has(name)) {
            scope.set(name, this.env[name]);
        }
    }

    /**
     * Is a parameter set?
     *
     * @param {string} name
     * @returns {boolean}
     */
    isSet(name) {
        if (/^[0-9]+$/.test(name)) {
            return name === '0' || Number(name) <= this.positional.length;
        }
        if ('?$#-!@*'.includes(name)) {
            return name !== '!' && ((name !== '@' && name !== '*') || this.positional.length > 0);
        }
        return Object.prototype.hasOwnProperty.call(this.env, name) || ['RANDOM', 'LINENO', 'SECONDS', 'UID', 'EUID',
            'PPID', 'BASH_VERSION', 'HOSTTYPE', 'OSTYPE'].includes(name);
    }

    /**
     * Value of a parameter.
     *
     * @param {string} name
     * @returns {string}
     */
    param(name) {
        switch (name) {
            case '?': return String(this.status);
            case '$': return '4242';
            case '#': return String(this.positional.length);
            case '0': return this.argv0;
            case '@':
            case '*': return this.positional.join((this.env.IFS ?? ' ')[0] ?? '');
            case '-': return this.interactive ? 'himBHs' : 'hB';
            case '!': return '';
            default:
        }
        if (/^[0-9]+$/.test(name)) {
            return this.positional[Number(name) - 1] ?? '';
        }
        if (Object.prototype.hasOwnProperty.call(this.env, name)) {
            return this.env[name];
        }
        switch (name) {
            case 'RANDOM':
                this.random = ((this.random ?? 12345) * 1103515245 + 12345) % 2147483648;
                return String(this.random % 32768);
            case 'LINENO': return String(this.lineno);
            case 'SECONDS': return String(this.clock - (this.startClock ?? this.clock));
            case 'UID':
            case 'EUID': return String(this.users[this.user].uid);
            case 'PPID': return '4241';
            case 'BASH_VERSION': return '5.2.21(1)-release';
            case 'HOSTTYPE': return 'x86_64';
            case 'OSTYPE': return 'linux-gnu';
            default: return '';
        }
    }

    /**
     * Value of a ${...} expansion with an operator.
     *
     * @param {Object} part
     * @returns {string}
     */
    paramOp(part) {
        const name = part.name;
        const set = this.isSet(name);
        const value = this.param(name);
        const arg = () => this.expandChars(part.arg || []).map((x) => x.c).join('');
        const assignable = () => {
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
                throw new ExpandError(`$${name}: cannot assign in this way`);
            }
        };
        switch (part.op) {
            case 'length':
                if (name === '@' || name === '*') {
                    return String(this.positional.length);
                }
                return String([...value].length);
            case '-': return set ? value : arg();
            case ':-': return set && value !== '' ? value : arg();
            case '+': return set ? arg() : '';
            case ':+': return set && value !== '' ? arg() : '';
            case '=':
            case ':=':
                if (set && (part.op === '=' || value !== '')) {
                    return value;
                }
                assignable();
                this.setVar(name, arg());
                return this.env[name];
            case '?':
            case ':?':
                if (set && (part.op === '?' || value !== '')) {
                    return value;
                }
                throw new ExpandError(`${name}: ${arg() || (part.op === '?' ? 'parameter not set' : 'parameter null or not set')}`);
            case '#':
            case '##':
            case '%':
            case '%%': {
                const re = globRegex(this.expandChars(part.arg || []), false);
                const chars = [...value];
                const n = chars.length;
                const order = part.op.length === 1 ? [...Array(n + 1).keys()] : [...Array(n + 1).keys()].reverse();
                for (const k of order) {
                    if (part.op[0] === '#') {
                        if (re.test(chars.slice(0, k).join(''))) {
                            return chars.slice(k).join('');
                        }
                    } else if (re.test(chars.slice(n - k).join(''))) {
                        return chars.slice(0, n - k).join('');
                    }
                }
                return value;
            }
            case '/':
            case '//': {
                let pat = this.expandChars(part.arg || []);
                let anchor = null;
                if (pat[0] && !part.arg[0].q && (pat[0].c === '#' || pat[0].c === '%') && part.arg[0].t === 'lit') {
                    anchor = pat[0].c;
                    pat = pat.slice(1);
                }
                const rep = this.expandChars(part.rep || []).map((x) => x.c).join('');
                if (!pat.length) {
                    return value;
                }
                const re = globRegex(pat, false);
                const chars = [...value];
                let out = '';
                let i = 0;
                let done = false;
                while (i <= chars.length) {
                    let matched = -1;
                    if (!done && (anchor !== '#' || i === 0)) {
                        for (let k = chars.length; k > i; k--) {
                            if ((anchor !== '%' || k === chars.length) && re.test(chars.slice(i, k).join(''))) {
                                matched = k;
                                break;
                            }
                        }
                    }
                    if (matched > 0) {
                        out += rep;
                        i = matched;
                        if (part.op === '/') {
                            done = true;
                        }
                        continue;
                    }
                    if (i < chars.length) {
                        out += chars[i];
                    }
                    i++;
                }
                return out;
            }
            case '^^': return value.toUpperCase();
            case ',,': return value.toLowerCase();
            case '^': return value.charAt(0).toUpperCase() + value.slice(1);
            case ',': return value.charAt(0).toLowerCase() + value.slice(1);
            case 'substr': {
                const [offText, lenText] = this.splitSubstr(part.arg);
                let off = Number(this.arith(offText));
                const list = name === '@' || name === '*' ? [this.argv0, ...this.positional] : [...value];
                if (off < 0) {
                    off = Math.max(0, list.length + off);
                }
                let picked = list.slice(off);
                if (lenText !== null) {
                    let len = Number(this.arith(lenText));
                    if (len < 0) {
                        len = Math.max(0, list.length - off + len);
                    }
                    picked = picked.slice(0, len);
                }
                return name === '@' || name === '*' ? picked.join(' ') : picked.join('');
            }
            default:
                return value;
        }
    }

    /**
     * Split the text after ${x: into offset and length.
     *
     * @param {string} text
     * @returns {[string, string|null]}
     */
    splitSubstr(text) {
        let depth = 0;
        for (let i = 0; i < text.length; i++) {
            if (text[i] === '(') {
                depth++;
            } else if (text[i] === ')') {
                depth--;
            } else if (text[i] === '?') {
                depth++;
            } else if (text[i] === ':' && depth > 0) {
                depth--;
            } else if (text[i] === ':' && depth === 0) {
                return [text.slice(0, i), text.slice(i + 1)];
            }
        }
        return [text, null];
    }

    /**
     * Run a command string in a child shell with the given stdin (awk system(), print | "cmd", "cmd" | getline).
     *
     * @param {string} src
     * @param {string} input text of stdin
     * @param {Object} fds
     * @param {boolean} [capture=false] collect stdout instead of writing it to fds[1]
     * @returns {{status: number, out: string}}
     */
    runText(src, input, fds, capture = false) {
        let tree;
        try {
            tree = parse(src, {script: true});
        } catch (e) {
            if (e instanceof ParseError) {
                this.emit(fds[2], `sh: 1: Syntax error: ${e.message}\n`);
                return {status: 2, out: ''};
            }
            throw e;
        }
        const pipe = {kind: 'pipe', buf: ''};
        const use = capture ? Object.assign({}, fds, {'1': pipe}) : fds;
        const saved = this.cur;
        const status = this.subshell(() => {
            this.runList(tree, use, new Reader(input));
            return this.status;
        });
        this.cur = saved;
        return {status, out: pipe.buf};
    }

    /**
     * Output of $(...) or `...`.
     *
     * @param {string} src
     * @returns {string}
     */
    commandSubstitution(src) {
        let tree;
        try {
            tree = parse(src, {script: true});
        } catch (e) {
            if (e instanceof ParseError) {
                this.emit(this.cur.fds[2], `${this.prefix()}command substitution: line ${e.line}: ${e.message}\n`);
                this.subStatus = 2;
                return '';
            }
            throw e;
        }
        const pipe = {kind: 'pipe', buf: ''};
        const fds = Object.assign({}, this.cur.fds, {'1': pipe});
        const saved = this.cur;
        const code = this.subshell(() => {
            this.runList(tree, fds, saved.reader);
            return this.status;
        });
        this.cur = saved;
        this.status = code;
        this.subStatus = code;
        return pipe.buf.replace(/\n+$/, '');
    }

    /**
     * Expand word parts into one string of characters with their glob flag (no field splitting).
     *
     * @param {Object[]} parts
     * @returns {Array<{c: string, g: boolean}>}
     */
    expandChars(parts) {
        const fields = this.expandFields(parts, false);
        const out = [];
        fields.forEach((f, i) => {
            if (i > 0) {
                out.push({c: ' ', g: false});
            }
            out.push(...f);
        });
        return out;
    }

    /**
     * Expand word parts into fields of characters.
     *
     * @param {Object[]} parts
     * @param {boolean} split field splitting of unquoted expansions
     * @returns {Array<Array<{c: string, g: boolean}>>}
     */
    expandFields(parts, split) {
        const fields = [];
        let current = null;
        const push = (c, g) => {
            if (!current) {
                current = [];
            }
            current.push({c, g});
        };
        const end = () => {
            if (current) {
                fields.push(current);
            }
            current = null;
        };
        const ifs = this.env.IFS ?? ' \t\n';
        const addValue = (value, quoted) => {
            if (quoted || !split) {
                current = current || [];
                for (const c of value) {
                    push(c, !quoted && '*?['.includes(c));
                }
                return;
            }
            if (ifs === '') {
                if (value !== '') {
                    for (const c of value) {
                        push(c, '*?['.includes(c));
                    }
                }
                return;
            }
            const r = splitIFS(value, ifs);
            if (!r.fields.length) {
                if (r.lead) {
                    end();
                }
                return;
            }
            if (r.lead) {
                end();
            }
            r.fields.forEach((f, i) => {
                if (i > 0) {
                    end();
                    current = [];
                } else if (f === '') {
                    current = current || [];
                }
                for (const c of f) {
                    push(c, '*?['.includes(c));
                }
            });
            if (r.trail) {
                end();
            }
        };
        for (const part of parts) {
            if (part.t === 'tilde') {
                const home = part.v === '' ? this.env.HOME : this.users[part.v]?.home;
                for (const c of home ?? `~${part.v}`) {
                    push(c, false);
                }
            } else if (part.t === 'lit') {
                if (part.v === '' && part.q) {
                    current = current || [];
                }
                for (const c of part.v) {
                    push(c, !part.q && '*?['.includes(c));
                }
            } else if (part.t === 'var') {
                if (!part.op && part.name === '@' && part.q && split) {
                    this.positional.forEach((v, i) => {
                        if (i > 0) {
                            end();
                            current = [];
                        }
                        current = current || [];
                        for (const c of v) {
                            push(c, false);
                        }
                    });
                    continue;
                }
                if (!part.op && this.options.nounset && !this.isSet(part.name) && part.name !== '@' && part.name !== '*') {
                    throw new ExpandError(`${part.name}: unbound variable`);
                }
                if ((part.name === '@' || part.name === '*') && !part.q && split && !part.op) {
                    for (const v of this.positional) {
                        addValue(v, false);
                        end();
                    }
                    continue;
                }
                const value = part.op ? this.paramOp(part) : this.param(part.name);
                addValue(value, part.q);
            } else if (part.t === 'cmd') {
                addValue(this.commandSubstitution(part.src), part.q);
            } else if (part.t === 'arith') {
                addValue(String(this.arith(part.src)), part.q);
            }
        }
        end();
        return fields;
    }

    /**
     * Expand a word into fields: tilde, parameters, command substitution, arithmetic, field splitting, globbing and
     * quote removal.
     *
     * @param {Object} word
     * @param {boolean} [split=true] split and glob (false for assignments, here-strings and case words)
     * @returns {string[]}
     */
    expandWord(word, split = true) {
        if (split) {
            const variants = braceExpand(word.parts);
            if (variants.length > 1) {
                return variants.flatMap((parts) => this.expandWord({parts, raw: word.raw}, true));
            }
            word = {parts: variants[0], raw: word.raw};
        }
        const fields = this.expandFields(word.parts, split);
        const result = [];
        for (const chars of fields) {
            const text = chars.map((x) => x.c).join('');
            if (split && chars.some((x) => x.g)) {
                const matches = this.glob(chars);
                if (matches.length) {
                    result.push(...matches);
                    continue;
                }
            }
            result.push(text);
        }
        if (!split && result.length === 0) {
            result.push('');
        }
        return result;
    }

    /**
     * Paths matching a glob pattern, sorted; empty when nothing matches.
     *
     * @param {Array<{c: string, g: boolean}>} chars
     * @returns {string[]}
     */
    glob(chars) {
        const absolute = chars[0] && chars[0].c === '/';
        const comps = [];
        let cur = [];
        for (const x of chars) {
            if (x.c === '/') {
                comps.push(cur);
                cur = [];
            } else {
                cur.push(x);
            }
        }
        comps.push(cur);
        let paths = [absolute ? '/' : ''];
        const startIndex = absolute ? 1 : 0;
        const join = (p, name) => {
            if (p === '' || p.endsWith('/')) {
                return p + name;
            }
            return `${p}/${name}`;
        };
        for (let i = startIndex; i < comps.length; i++) {
            const comp = comps[i];
            const lastComp = i === comps.length - 1;
            const next = [];
            if (comp.length === 0) {
                if (lastComp) {
                    paths = paths.filter((p) => this.isDir(p)).map((p) => p + (p.endsWith('/') ? '' : '/'));
                }
                continue;
            }
            if (!comp.some((x) => x.g)) {
                const name = comp.map((x) => x.c).join('');
                for (const p of paths) {
                    const full = join(p, name);
                    if (this.vfs.exists(full || '.', this.cwd, true) || this.vfs.exists(full, this.cwd, false)) {
                        next.push(full);
                    }
                }
            } else {
                const re = globRegex(comp);
                const dotOk = comp[0].c === '.';
                for (const p of paths) {
                    let dir;
                    try {
                        dir = this.vfs.get(p || '.', this.cwd);
                    } catch (e) {
                        continue;
                    }
                    if (dir.type !== 'dir' || !this.vfs.can(dir, 4)) {
                        continue;
                    }
                    for (const [name] of this.vfs.entries(dir)) {
                        if ((name.startsWith('.') && !dotOk) || !re.test(name)) {
                            continue;
                        }
                        next.push(join(p, name));
                    }
                }
            }
            paths = next;
            if (!paths.length) {
                return [];
            }
        }
        return paths.sort(compareBytes);
    }

    /**
     * Is the path a directory (following links)?
     *
     * @param {string} path
     * @returns {boolean}
     */
    isDir(path) {
        try {
            return this.vfs.get(path || '.', this.cwd).type === 'dir';
        } catch (e) {
            return false;
        }
    }

    /**
     * Kind of a command name for type, which and command -v.
     *
     * @param {string} name
     * @returns {{kind: string, path?: string}|null} alias, keyword, function, builtin, file
     */
    lookup(name) {
        if (this.aliases[name] !== undefined) {
            return {kind: 'alias', text: this.aliases[name]};
        }
        if (RESERVED.has(name)) {
            return {kind: 'keyword'};
        }
        if (this.functions[name]) {
            return {kind: 'function'};
        }
        if (this.builtinTable[name]) {
            return {kind: 'builtin'};
        }
        if (this.commands[name]) {
            return {kind: 'file', path: `${this.packages.directory(name)}/${name}`};
        }
        const found = name.includes('/') ? null : this.findInPath(name);
        return found ? {kind: 'file', path: found} : null;
    }

    /**
     * Save text from the editor into a file, as the user (permissions and quotas apply).
     *
     * @param {string} path absolute path
     * @param {string} content
     * @param {number|null} [uid] 0 when the editor was opened with sudo
     * @returns {string|null} error message or null
     */
    saveEdit(path, content, uid = null) {
        const wrong = crontabError(path, content) || visudoError(this, path, content);
        if (wrong) {
            return wrong;
        }
        const asRoot = uid === 0 && this.vfs.uid !== 0;
        const saved = [this.vfs.uid, this.vfs.gid];
        if (asRoot) {
            this.vfs.uid = 0;
            this.vfs.gid = 0;
        }
        try {
            const created = !this.vfs.exists(path, '/');
            const node = this.vfs.writeFile(path, '/', '', true);
            this.vfs.setContent(node, content, path);
            if (created && this.visudoPath === path) {
                node.mode = 0o440;
            }
            const edit = {line: this.history.length, path, content};
            if (asRoot) {
                edit.uid = 0;
            }
            this.edits.push(edit);
            return null;
        } catch (e) {
            if (e instanceof FsError) {
                return e.code === 'EDQUOT' && !e.userQuota ? this.t('msg_quota') : `${path}: ${ERRORS[e.code] || e.code}`;
            }
            throw e;
        } finally {
            [this.vfs.uid, this.vfs.gid] = saved;
        }
    }

    /**
     * Every file, directory and link outside .git folders, for snapshots and tests.
     *
     * @param {string} [base] directory to dump (default /)
     * @returns {Object} path => {type, mode, owner, group, content | target, [acl], [defaultAcl]}
     */
    dump(base = '/') {
        const out = {};
        const dir = this.vfs.get(base, '/');
        for (const [rel, node] of this.vfs.list(dir)) {
            if (rel === '.git' || rel.startsWith('.git/') || rel.includes('/.git/') || rel.endsWith('/.git')) {
                continue;
            }
            const entry = {type: node.type, mode: node.mode, owner: this.userName(node.uid), group: this.groupName(node.gid)};
            if (node.type === 'file') {
                entry.content = node.content;
            } else if (node.type === 'link') {
                entry.target = node.target;
            }
            Object.assign(entry, aclSummary(this, node));
            out[rel] = entry;
        }
        return out;
    }
}
