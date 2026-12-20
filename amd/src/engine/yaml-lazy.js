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
 * A YAML subset parser for GitHub workflows (and, later, Docker Compose files): block maps and lists, plain, quoted and
 * block (| and >) scalars, flow lists and maps, comments. No anchors, tags or multiple documents. Errors carry the line.
 *
 * @module     filter_shelllab/engine/yaml-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, no-nested-ternary */

export class YamlError extends Error {
    /**
     * @param {string} message
     * @param {number} line 1-based line number
     */
    constructor(message, line) {
        super(`line ${line}: ${message}`);
        this.line = line;
    }
}

/**
 * Convert a plain scalar to null, boolean, number or string (YAML 1.2 core schema).
 *
 * @param {string} s
 * @returns {*}
 */
const plain = (s) => {
    if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') {
        return null;
    }
    if (/^(true|True|TRUE)$/.test(s)) {
        return true;
    }
    if (/^(false|False|FALSE)$/.test(s)) {
        return false;
    }
    if (/^[-+]?[0-9]+$/.test(s)) {
        return parseInt(s, 10);
    }
    if (/^0x[0-9a-fA-F]+$/.test(s)) {
        return parseInt(s.slice(2), 16);
    }
    if (/^0o[0-7]+$/.test(s)) {
        return parseInt(s.slice(2), 8);
    }
    if (/^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/.test(s)) {
        return parseFloat(s);
    }
    return s;
};

const ESCAPES = {n: '\n', t: '\t', r: '\r', '0': '\0', '"': '"', '\\': '\\', '/': '/', ' ': ' ', a: '\x07', b: '\b', e: '\x1b'};

/**
 * Read a quoted scalar that starts at text[pos].
 *
 * @param {string} text
 * @param {number} pos index of the opening quote
 * @param {number} line
 * @returns {{value: string, end: number}} end is the index after the closing quote
 */
const quoted = (text, pos, line) => {
    const q = text[pos];
    let out = '';
    let i = pos + 1;
    while (i < text.length) {
        const c = text[i];
        if (q === "'") {
            if (c === "'") {
                if (text[i + 1] === "'") {
                    out += "'";
                    i += 2;
                    continue;
                }
                return {value: out, end: i + 1};
            }
            out += c;
            i++;
        } else if (c === '\\') {
            const n = text[i + 1];
            if (n === 'x' || n === 'u') {
                const len = n === 'x' ? 2 : 4;
                out += String.fromCharCode(parseInt(text.slice(i + 2, i + 2 + len), 16));
                i += 2 + len;
            } else if (n in ESCAPES) {
                out += ESCAPES[n];
                i += 2;
            } else {
                throw new YamlError(`unknown escape sequence \\${n}`, line);
            }
        } else if (c === '"') {
            return {value: out, end: i + 1};
        } else {
            out += c;
            i++;
        }
    }
    throw new YamlError('unterminated quoted string', line);
};

/**
 * Remove a trailing comment (a # that follows a space) outside quotes.
 *
 * @param {string} s
 * @returns {string}
 */
const stripComment = (s) => {
    let q = null;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (q) {
            if (c === '\\' && q === '"') {
                i++;
            } else if (c === q) {
                q = null;
            }
        } else if ((c === '"' || c === "'") && (i === 0 || /[\s[{,:]/.test(s[i - 1]))) {
            q = c;
        } else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) {
            return s.slice(0, i).replace(/\s+$/, '');
        }
    }
    return s.replace(/\s+$/, '');
};

/**
 * Parse a flow collection or scalar that starts at text[pos].
 *
 * @param {string} text
 * @param {number} pos
 * @param {number} line
 * @param {boolean} inFlow true inside [] or {}, where , ] } end a plain scalar
 * @returns {{value: *, end: number}}
 */
const flow = (text, pos, line, inFlow) => {
    let i = pos;
    const skip = () => {
        while (i < text.length && /\s/.test(text[i])) {
            i++;
        }
    };
    skip();
    const c = text[i];
    if (c === '[') {
        const list = [];
        i++;
        for (;;) {
            skip();
            if (text[i] === ']') {
                return {value: list, end: i + 1};
            }
            if (i >= text.length) {
                throw new YamlError('unterminated flow sequence', line);
            }
            const item = flow(text, i, line, true);
            list.push(item.value);
            i = item.end;
            skip();
            if (text[i] === ',') {
                i++;
            } else if (i >= text.length) {
                throw new YamlError('unterminated flow sequence', line);
            } else if (text[i] !== ']') {
                throw new YamlError("expected ',' or ']' in flow sequence", line);
            }
        }
    }
    if (c === '{') {
        const map = {};
        i++;
        for (;;) {
            skip();
            if (text[i] === '}') {
                return {value: map, end: i + 1};
            }
            if (i >= text.length) {
                throw new YamlError('unterminated flow mapping', line);
            }
            const key = flow(text, i, line, true);
            i = key.end;
            skip();
            let value = null;
            if (text[i] === ':') {
                i++;
                skip();
                if (text[i] !== ',' && text[i] !== '}') {
                    const v = flow(text, i, line, true);
                    value = v.value;
                    i = v.end;
                }
            }
            map[String(key.value)] = value;
            skip();
            if (text[i] === ',') {
                i++;
            } else if (i >= text.length) {
                throw new YamlError('unterminated flow mapping', line);
            } else if (text[i] !== '}') {
                throw new YamlError("expected ',' or '}' in flow mapping", line);
            }
        }
    }
    if (c === '"' || c === "'") {
        const q = quoted(text, i, line);
        return {value: q.value, end: q.end};
    }
    let j = i;
    while (j < text.length) {
        const d = text[j];
        if (inFlow && (d === ',' || d === ']' || d === '}')) {
            break;
        }
        if (inFlow && d === ':' && (j + 1 >= text.length || /[\s,\]}]/.test(text[j + 1]))) {
            break;
        }
        j++;
    }
    return {value: plain(text.slice(i, j).trim()), end: j};
};

/**
 * Split "key: value" at the first colon that is followed by a space or the end; null if the text is not a map entry.
 *
 * @param {string} s text without comments
 * @param {number} line
 * @returns {{key: string, rest: string}|null}
 */
const splitKey = (s, line) => {
    if (s[0] === '"' || s[0] === "'") {
        const q = quoted(s, 0, line);
        const after = s.slice(q.end);
        const m = /^\s*:(\s+|$)/.exec(after);
        return m ? {key: q.value, rest: after.slice(m[0].length)} : null;
    }
    if (s[0] === '[' || s[0] === '{') {
        return null;
    }
    const m = /^(.*?):(\s+|$)/.exec(s);
    return m ? {key: m[1].trim(), rest: s.slice(m[0].length)} : null;
};

class Parser {
    /**
     * @param {string} source
     */
    constructor(source) {
        this.lines = [];
        const raw = source.replace(/\r\n?/g, '\n').split('\n');
        raw.forEach((text, n) => {
            const indentMatch = /^( *)(\t*)/.exec(text);
            const rest = text.slice(indentMatch[0].length);
            this.lines.push({n: n + 1, raw: text, indent: indentMatch[1].length, tab: indentMatch[2].length > 0, rest});
        });
        this.pos = 0;
    }

    /**
     * The next line that holds content (not blank, not a comment), or null. Does not consume it.
     *
     * @returns {Object|null}
     */
    peek() {
        while (this.pos < this.lines.length) {
            const l = this.lines[this.pos];
            const t = l.rest.trim();
            if (t === '' || t[0] === '#' || (l.indent === 0 && /^---\s*$/.test(t) && this.pos === this.firstContent())) {
                this.pos++;
                continue;
            }
            if (l.tab && l.rest.trim() !== '') {
                throw new YamlError('found a tab character where an indentation space is expected', l.n);
            }
            if (l.indent === 0 && /^(---|\.\.\.)(\s|$)/.test(l.rest)) {
                throw new YamlError('multiple documents are not supported', l.n);
            }
            return l;
        }
        return null;
    }

    firstContent() {
        for (let i = 0; i < this.lines.length; i++) {
            const t = this.lines[i].rest.trim();
            if (t !== '' && t[0] !== '#') {
                return i;
            }
        }
        return -1;
    }

    /**
     * Parse the document.
     *
     * @returns {*}
     */
    document() {
        const first = this.peek();
        if (!first) {
            return null;
        }
        const value = this.node(first.indent);
        const extra = this.peek();
        if (extra) {
            throw new YamlError('did not find expected <document start>', extra.n);
        }
        return value;
    }

    /**
     * Parse the block node that starts at the next content line, which is indented by exactly `indent`.
     *
     * @param {number} indent
     * @returns {*}
     */
    node(indent) {
        const l = this.peek();
        if (/^-(\s|$)/.test(l.rest)) {
            return this.sequence(indent);
        }
        const text = stripComment(l.rest);
        if (splitKey(text, l.n)) {
            return this.mapping(indent);
        }
        // A scalar, possibly a multi-line plain scalar or a flow collection.
        this.pos++;
        return this.inlineValue(text, l, indent - 1);
    }

    /**
     * The value after "key:" or "- " given as text on the same line.
     *
     * @param {string} text value text, comment removed
     * @param {Object} l the line
     * @param {number} parentIndent indent of the parent construct
     * @returns {*}
     */
    inlineValue(text, l, parentIndent) {
        if (text[0] === '|' || text[0] === '>') {
            return this.blockScalar(text, l, parentIndent);
        }
        if (text[0] === '&' || text[0] === '*' || text[0] === '!') {
            throw new YamlError('anchors, aliases and tags are not supported', l.n);
        }
        if (text[0] === '[' || text[0] === '{') {
            let full = text;
            let line = l;
            for (;;) {
                try {
                    const r = flow(full, 0, l.n, false);
                    if (full.slice(r.end).trim() !== '') {
                        throw new YamlError('unexpected text after a flow collection', l.n);
                    }
                    return r.value;
                } catch (e) {
                    if (!/unterminated flow/.test(e.message) || this.pos >= this.lines.length) {
                        throw e;
                    }
                    line = this.lines[this.pos++];
                    full += ` ${stripComment(line.rest.trim())}`;
                }
            }
        }
        if (text[0] === '"' || text[0] === "'") {
            let full = text;
            for (;;) {
                try {
                    const q = quoted(full, 0, l.n);
                    if (full.slice(q.end).trim() !== '') {
                        throw new YamlError('unexpected text after a quoted string', l.n);
                    }
                    return q.value;
                } catch (e) {
                    if (!/unterminated/.test(e.message) || this.pos >= this.lines.length) {
                        throw e;
                    }
                    const next = this.lines[this.pos++];
                    full += next.rest.trim() === '' ? '\n' : ` ${next.rest.trim()}`;
                }
            }
        }
        // Plain scalar, continued on more indented lines.
        let value = text;
        for (;;) {
            const nxt = this.peek();
            if (!nxt || nxt.indent <= parentIndent) {
                break;
            }
            this.pos++;
            value += ` ${stripComment(nxt.rest.trim())}`;
        }
        return plain(value.trim());
    }

    /**
     * Value of "key:" with the value on the next lines (or empty).
     *
     * @param {number} indent indent of the key
     * @param {boolean} allowSameIndentList true for a list that is not indented under its key
     * @returns {*}
     */
    nested(indent, allowSameIndentList) {
        const nxt = this.peek();
        if (!nxt) {
            return null;
        }
        if (nxt.indent > indent) {
            return this.node(nxt.indent);
        }
        if (allowSameIndentList && nxt.indent === indent && /^-(\s|$)/.test(nxt.rest)) {
            return this.sequence(indent);
        }
        return null;
    }

    mapping(indent) {
        const map = {};
        for (;;) {
            const l = this.peek();
            if (!l || l.indent < indent) {
                return map;
            }
            if (l.indent > indent) {
                throw new YamlError('bad indentation of a mapping entry', l.n);
            }
            if (/^-(\s|$)/.test(l.rest)) {
                return map;
            }
            this.entry(map, l, l.rest, indent);
        }
    }

    /**
     * Parse one "key: value" entry whose text starts at column `indent` (text may begin after a "- ").
     *
     * @param {Object} map
     * @param {Object} l line
     * @param {string} src the text of the entry
     * @param {number} indent column of the key
     */
    entry(map, l, src, indent) {
        const text = stripComment(src);
        const kv = splitKey(text, l.n);
        if (!kv) {
            throw new YamlError('could not find expected ":"', l.n);
        }
        if (Object.prototype.hasOwnProperty.call(map, kv.key)) {
            throw new YamlError(`duplicate key "${kv.key}"`, l.n);
        }
        this.pos++;
        map[kv.key] = kv.rest === '' ? this.nested(indent, true) : this.inlineValue(kv.rest, l, indent);
    }

    sequence(indent) {
        const list = [];
        for (;;) {
            const l = this.peek();
            if (!l || l.indent < indent || !/^-(\s|$)/.test(l.rest)) {
                if (l && l.indent > indent) {
                    throw new YamlError('bad indentation of a sequence entry', l.n);
                }
                return list;
            }
            if (l.indent > indent) {
                throw new YamlError('bad indentation of a sequence entry', l.n);
            }
            const after = l.rest.slice(1);
            const gap = /^ */.exec(after)[0].length;
            const body = after.slice(gap);
            const bodyText = stripComment(body);
            if (bodyText === '') {
                this.pos++;
                list.push(this.nested(indent, false));
                continue;
            }
            const col = indent + 1 + gap;
            const kv = bodyText[0] === '|' || bodyText[0] === '>' ? null : splitKey(bodyText, l.n);
            if (kv) {
                // "- key: value": a mapping whose first key sits on the "- " line.
                const map = {};
                this.entry(map, l, body, col);
                const more = this.peek();
                if (more && more.indent === col && !/^-(\s|$)/.test(more.rest)) {
                    Object.assign(map, this.mapping(col));
                } else if (more && more.indent > indent && more.indent !== col && !/^-(\s|$)/.test(more.rest)) {
                    throw new YamlError('bad indentation of a mapping entry', more.n);
                }
                list.push(map);
            } else if (/^-(\s|$)/.test(bodyText)) {
                // "- - x": a nested list on the same line.
                const saved = this.lines[this.pos];
                this.lines[this.pos] = Object.assign({}, saved, {indent: col, rest: body});
                list.push(this.sequence(col));
            } else {
                this.pos++;
                list.push(this.inlineValue(bodyText, l, indent));
            }
        }
    }

    /**
     * Literal (|) or folded (>) block scalar; the header is already consumed.
     *
     * @param {string} header e.g. "|", ">-", "|2+"
     * @param {Object} l line of the header
     * @param {number} parentIndent
     * @returns {string}
     */
    blockScalar(header, l, parentIndent) {
        const m = /^([|>])([-+]?)([1-9]?)([-+]?)$/.exec(header);
        if (!m) {
            throw new YamlError('invalid block scalar header', l.n);
        }
        const folded = m[1] === '>';
        const chomp = m[2] || m[4];
        let blockIndent = m[3] ? parentIndent + parseInt(m[3], 10) : -1;
        const body = [];
        while (this.pos < this.lines.length) {
            const x = this.lines[this.pos];
            const blank = x.raw.trim() === '';
            if (!blank && blockIndent < 0) {
                if (x.indent <= parentIndent) {
                    break;
                }
                blockIndent = x.indent;
            }
            if (!blank && x.indent < blockIndent) {
                break;
            }
            if (!blank && x.indent <= parentIndent) {
                break;
            }
            body.push(blank ? '' : x.raw.slice(blockIndent));
            this.pos++;
        }
        let trailing = 0;
        while (body.length && body[body.length - 1] === '') {
            body.pop();
            trailing++;
        }
        let text;
        if (!folded) {
            text = body.join('\n');
        } else {
            text = '';
            for (let i = 0; i < body.length; i++) {
                const cur = body[i];
                if (i > 0) {
                    const prev = body[i - 1];
                    if (cur === '' || prev === '') {
                        text += cur === '' ? '\n' : (prev === '' ? '' : '\n');
                    } else if (/^\s/.test(cur) || /^\s/.test(prev)) {
                        text += '\n';
                    } else {
                        text += ' ';
                    }
                }
                text += cur;
            }
            // A single blank line between two text lines already folded into one newline above.
            text = text.replace(/\n\n/g, '\n\n');
        }
        if (body.length === 0) {
            return chomp === '+' ? '\n'.repeat(trailing) : '';
        }
        if (chomp === '-') {
            return text;
        }
        return chomp === '+' ? text + '\n'.repeat(trailing + 1) : `${text}\n`;
    }
}

/**
 * Parse a YAML document.
 *
 * @param {string} source
 * @returns {*} the value
 * @throws {YamlError}
 */
export const parseYaml = (source) => new Parser(source).document();

/**
 * Check a YAML document: the error message with the line number, or '' when it is valid.
 *
 * @param {string} source
 * @returns {string}
 */
export const yamlProblem = (source) => {
    try {
        parseYaml(source);
        return '';
    } catch (e) {
        if (e instanceof YamlError) {
            return e.message;
        }
        throw e;
    }
};

/**
 * Read a value by a dotted path (a.b.0.c); undefined when a step is missing.
 *
 * @param {*} data
 * @param {string} path
 * @returns {*}
 */
export const yamlGet = (data, path) => {
    let cur = data;
    for (const part of String(path).split('.').filter((p) => p !== '')) {
        if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, part)) {
            return undefined;
        }
        cur = cur[part];
    }
    return cur;
};
