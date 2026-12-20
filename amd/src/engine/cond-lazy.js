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
 * Conditional expressions: the test and [ builtins and the [[ ]] command.
 *
 * @module     filter_shelllab/engine/cond-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-bitwise */

import {FsError, compareBytes} from './vfs-lazy';
import {evaluate} from './arith-lazy';
import {posixToJs} from './builtins_text-lazy';
import {globRegex} from './glob-lazy';

/** A test usage error: exit status 2. */
export class TestError extends Error {}

const UNARY = new Set(['-e', '-a', '-f', '-d', '-r', '-w', '-x', '-s', '-L', '-h', '-z', '-n', '-b', '-c', '-p', '-S', '-g',
    '-u', '-k', '-O', '-G', '-N', '-t', '-v']);
const BINARY = new Set(['=', '==', '!=', '<', '>', '-eq', '-ne', '-lt', '-le', '-gt', '-ge', '-nt', '-ot', '-ef']);

/**
 * A file test.
 *
 * @param {Object} sh shell
 * @param {string} op
 * @param {string} path
 * @returns {boolean}
 */
const fileTest = (sh, op, path) => {
    if (op === '-L' || op === '-h') {
        try {
            return sh.vfs.get(path, sh.cwd, false).type === 'link';
        } catch (e) {
            return false;
        }
    }
    let node;
    try {
        node = sh.vfs.get(path, sh.cwd);
    } catch (e) {
        if (e instanceof FsError) {
            return false;
        }
        throw e;
    }
    switch (op) {
        case '-e':
        case '-a': return true;
        case '-f': return node.type === 'file';
        case '-d': return node.type === 'dir';
        case '-r': return sh.vfs.can(node, 4);
        case '-w': return sh.vfs.can(node, 2);
        case '-x': return sh.vfs.can(node, 1) && (sh.vfs.uid !== 0 || node.type === 'dir' || (node.mode & 0o111) !== 0);
        case '-s': return node.type === 'dir' || (node.type === 'file' && node.content.length > 0);
        case '-u': return (node.mode & 0o4000) !== 0;
        case '-g': return (node.mode & 0o2000) !== 0;
        case '-k': return (node.mode & 0o1000) !== 0;
        case '-O': return node.uid === sh.vfs.uid;
        case '-G': return node.gid === sh.vfs.gid;
        case '-N': return false;
        default: return false;
    }
};

/**
 * The mtime and inode of a path, or null.
 *
 * @param {Object} sh
 * @param {string} path
 * @returns {Object|null}
 */
const stat = (sh, path) => {
    try {
        return sh.vfs.get(path, sh.cwd);
    } catch (e) {
        return null;
    }
};

/**
 * A unary test.
 *
 * @param {Object} sh
 * @param {string} op
 * @param {string} a
 * @returns {boolean}
 */
const unary = (sh, op, a) => {
    if (op === '-z') {
        return a === '';
    }
    if (op === '-n') {
        return a !== '';
    }
    if (op === '-t') {
        return false;
    }
    if (op === '-v') {
        return sh.isSet(a);
    }
    return fileTest(sh, op, a);
};

/**
 * Integer of a test operand.
 *
 * @param {string} s
 * @param {string} cmd [ or test
 * @returns {bigint}
 */
const integer = (s, cmd) => {
    const t = s.trim();
    if (!/^[-+]?[0-9]+$/.test(t)) {
        throw new TestError(`${cmd}: ${s}: integer expression expected`);
    }
    return BigInt(t);
};

/**
 * A binary test.
 *
 * @param {Object} sh
 * @param {string} op
 * @param {string} a
 * @param {string} b
 * @param {Function} num converts an operand to an integer
 * @returns {boolean}
 */
const binary = (sh, op, a, b, num) => {
    switch (op) {
        case '=':
        case '==': return a === b;
        case '!=': return a !== b;
        case '<': return compareBytes(a, b) < 0;
        case '>': return compareBytes(a, b) > 0;
        case '-eq': return num(a) === num(b);
        case '-ne': return num(a) !== num(b);
        case '-lt': return num(a) < num(b);
        case '-le': return num(a) <= num(b);
        case '-gt': return num(a) > num(b);
        case '-ge': return num(a) >= num(b);
        case '-nt':
        case '-ot': {
            const x = stat(sh, a);
            const y = stat(sh, b);
            if (op === '-nt') {
                return !!x && (!y || x.mtime > y.mtime);
            }
            return !!y && (!x || x.mtime < y.mtime);
        }
        case '-ef': {
            const x = stat(sh, a);
            const y = stat(sh, b);
            return !!x && !!y && x === y;
        }
        default: return false;
    }
};

/**
 * Evaluate the arguments of test or [.
 *
 * @param {string[]} args without the closing ]
 * @param {Object} sh
 * @param {string} cmd test or [
 * @returns {boolean}
 */
export const testArgs = (args, sh, cmd) => {
    const num = (s) => integer(s, cmd);
    let i = 0;
    const n = args.length;
    const three = (a, op, b) => {
        if (BINARY.has(op)) {
            return binary(sh, op, a, b, num);
        }
        if (op === '-a') {
            return a !== '' && b !== '';
        }
        if (op === '-o') {
            return a !== '' || b !== '';
        }
        if (a === '!') {
            return !two(op, b);
        }
        if (a === '(' && b === ')') {
            return op !== '';
        }
        throw new TestError(`${cmd}: ${op}: binary operator expected`);
    };
    const two = (a, b) => {
        if (a === '!') {
            return b === '';
        }
        if (UNARY.has(a)) {
            return unary(sh, a, b);
        }
        throw new TestError(`${cmd}: ${a}: unary operator expected`);
    };
    if (n === 0) {
        return false;
    }
    if (n === 1) {
        return args[0] !== '';
    }
    if (n === 2) {
        return two(args[0], args[1]);
    }
    if (n === 3) {
        return three(args[0], args[1], args[2]);
    }
    if (n === 4 && args[0] === '!') {
        return !three(args[1], args[2], args[3]);
    }
    if (n === 4 && args[0] === '(' && args[3] === ')') {
        return two(args[1], args[2]);
    }
    const orE = () => {
        let v = andE();
        while (args[i] === '-o') {
            i++;
            const w = andE();
            v = v || w;
        }
        return v;
    };
    const andE = () => {
        let v = notE();
        while (args[i] === '-a') {
            i++;
            const w = notE();
            v = v && w;
        }
        return v;
    };
    const notE = () => {
        if (args[i] === '!') {
            i++;
            return !notE();
        }
        return prim();
    };
    const prim = () => {
        if (i >= n) {
            throw new TestError(`${cmd}: argument expected`);
        }
        if (args[i] === '(') {
            i++;
            const v = orE();
            if (args[i] !== ')') {
                throw new TestError(`${cmd}: \`)' expected`);
            }
            i++;
            return v;
        }
        if (i + 2 < n + 1 && BINARY.has(args[i + 1])) {
            const v = binary(sh, args[i + 1], args[i], args[i + 2] ?? '', num);
            i += 3;
            return v;
        }
        if (UNARY.has(args[i]) && i + 1 < n) {
            const v = unary(sh, args[i], args[i + 1]);
            i += 2;
            return v;
        }
        return args[i++] !== '';
    };
    const v = orE();
    if (i < n) {
        throw new TestError(`${cmd}: too many arguments`);
    }
    return v;
};

/**
 * Evaluate a [[ ]] expression tree.
 *
 * @param {Object} e
 * @param {Object} sh
 * @returns {boolean}
 */
export const condEval = (e, sh) => {
    const word = (w) => sh.expandWord(w, false).join('');
    const arith = (w) => evaluate(word(w), {get: (n) => sh.param(n), set: (n, v) => sh.setVar(n, v)});
    switch (e.t) {
        case 'or': return condEval(e.a, sh) || condEval(e.b, sh);
        case 'and': return condEval(e.a, sh) && condEval(e.b, sh);
        case 'not': return !condEval(e.a, sh);
        case 'string': return word(e.a) !== '';
        case 'unary': return unary(sh, e.op, word(e.a));
        case 'binary': {
            const a = word(e.a);
            if (e.op === '==' || e.op === '=' || e.op === '!=') {
                const chars = sh.expandChars(e.b.parts);
                const ok = globRegex(chars, false).test(a);
                return e.op === '!=' ? !ok : ok;
            }
            if (e.op === '=~') {
                const pattern = word(e.b);
                let re;
                try {
                    re = new RegExp(posixToJs(pattern, true), 'u');
                } catch (err) {
                    return false;
                }
                const m = re.exec(a);
                sh.setVar('BASH_REMATCH', m ? m[0] : '');
                return !!m;
            }
            if (['-eq', '-ne', '-lt', '-le', '-gt', '-ge'].includes(e.op)) {
                const x = arith(e.a);
                const y = arith(e.b);
                return binary(sh, e.op, String(x), String(y), (s) => BigInt(s));
            }
            return binary(sh, e.op, a, word(e.b), (s) => BigInt(s));
        }
        default: return false;
    }
};
