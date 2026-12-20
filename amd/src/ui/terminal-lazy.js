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
 * The line terminal of ShellLab: coloured output, prompt, history, reverse search, Tab completion, the usual Ctrl keys
 * of readline and the key bar for touch screens.
 *
 * @module     filter_shelllab/ui/terminal-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity */

import {parseAnsi} from './ansi-lazy';

/** The terminal widget around the elements of the viewer template. */
export class Terminal {
    /**
     * @param {HTMLElement} root element with data-region="output", "prompt", "input" and the key bar
     * @param {Object} options
     * @param {Function} options.onLine called with the entered line
     * @param {Function} [options.complete] (line, cursor) => {start, end, text, candidates}
     * @param {Function} [options.onInterrupt] Ctrl+C
     * @param {Function} [options.t] strings of the terminal (search prompt)
     */
    constructor(root, options) {
        this.root = root;
        this.output = root.querySelector('[data-region="output"]');
        this.promptEl = root.querySelector('[data-region="prompt"]');
        this.input = root.querySelector('[data-region="input"]');
        this.options = options;
        this.t = options.t || ((key) => key);
        this.history = [];
        this.pos = 0;
        this.draft = '';
        this.prompt = '';
        this.search = null;
        this.lastTab = null;
        this.ansi = [null, {bold: false, fg: null, bg: null}, {bold: false, fg: null, bg: null}];
        if (this.input) {
            this.input.addEventListener('keydown', (e) => this.onKey(e));
            this.input.addEventListener('input', () => this.onInput());
        }
        root.querySelectorAll('[data-key]').forEach((button) => {
            button.addEventListener('click', (e) => {
                e.preventDefault();
                this.pressKey(button.dataset.key);
                this.focus();
            });
        });
    }

    /**
     * Focus the command line.
     */
    focus() {
        if (this.input) {
            this.input.focus({preventScroll: true});
        }
    }

    /**
     * Show a prompt.
     *
     * @param {string} text
     */
    setPrompt(text) {
        this.prompt = text;
        if (this.promptEl && !this.search) {
            this.promptEl.textContent = text;
        }
    }

    /**
     * Append output (with ANSI colours) to the screen.
     *
     * @param {string} text
     * @param {number} [fd=1] 1 stdout, 2 stderr
     * @param {string} [extra] class of every segment (the echo of a command line)
     */
    write(text, fd = 1, extra = '') {
        const frag = document.createDocumentFragment();
        for (const seg of parseAnsi(text, this.ansi[fd] || this.ansi[1])) {
            const span = document.createElement('span');
            const cls = [seg.cls, extra, fd === 2 && !seg.cls ? 'shelllab-err' : ''].filter(Boolean).join(' ');
            if (cls) {
                span.className = cls;
            }
            span.textContent = seg.text;
            frag.appendChild(span);
        }
        this.output.appendChild(frag);
        this.output.scrollTop = this.output.scrollHeight;
    }

    /**
     * Echo an entered line after its prompt.
     *
     * @param {string} prompt
     * @param {string} line
     */
    echo(prompt, line) {
        this.write(prompt, 1, 'shelllab-prompt-echo');
        this.write(`${line}\n`, 1, 'shelllab-echo');
    }

    /**
     * Clear the screen.
     */
    clear() {
        this.output.textContent = '';
    }

    /**
     * Remember a line for the arrow keys and Ctrl+R.
     *
     * @param {string} line
     */
    remember(line) {
        if (line.trim() !== '' && this.history[this.history.length - 1] !== line) {
            this.history.push(line);
        }
        this.pos = this.history.length;
        this.draft = '';
    }

    /**
     * Replace the text of the command line and put the cursor at a position.
     *
     * @param {string} value
     * @param {number} [cursor] end of the text when not given
     */
    setLine(value, cursor) {
        this.input.value = value;
        const at = cursor ?? value.length;
        this.input.setSelectionRange(at, at);
    }

    /**
     * Run a key of the key bar.
     *
     * @param {string} key tab, ctrl-c, up, down, left, right or a character
     */
    pressKey(key) {
        if (!this.input) {
            return;
        }
        const fake = {key, ctrlKey: false, altKey: false, metaKey: false, preventDefault: () => null};
        if (key === 'tab') {
            this.onKey(Object.assign(fake, {key: 'Tab'}));
        } else if (key === 'ctrl-c') {
            this.onKey(Object.assign(fake, {key: 'c', ctrlKey: true}));
        } else if (key === 'up' || key === 'down') {
            this.onKey(Object.assign(fake, {key: key === 'up' ? 'ArrowUp' : 'ArrowDown'}));
        } else {
            const at = this.input.selectionStart ?? this.input.value.length;
            const v = this.input.value;
            this.setLine(v.slice(0, at) + key + v.slice(this.input.selectionEnd ?? at), at + key.length);
        }
    }

    /**
     * Update the reverse search while typing.
     */
    onInput() {
        this.lastTab = null;
        if (this.search) {
            this.search.query = this.input.value;
            this.search.from = this.history.length;
            this.findMatch();
        }
    }

    /**
     * Find the next older history line that contains the search text.
     */
    findMatch() {
        const s = this.search;
        let found = null;
        for (let i = Math.min(s.from, this.history.length) - 1; i >= 0; i--) {
            if (s.query !== '' && this.history[i].includes(s.query)) {
                found = i;
                break;
            }
        }
        s.index = found;
        const match = found === null ? '' : this.history[found];
        this.promptEl.textContent = `(${this.t(found === null && s.query !== '' ? 'term_search_failed' : 'term_search')})` +
            `'${s.query}': ${match}  `;
    }

    /**
     * Leave the reverse search, keeping the found line (or the typed one when nothing matched).
     *
     * @param {boolean} keep put the found line on the command line
     */
    endSearch(keep) {
        const s = this.search;
        this.search = null;
        this.promptEl.textContent = this.prompt;
        if (keep && s && s.index !== null) {
            this.setLine(this.history[s.index]);
        } else if (s) {
            this.setLine(keep ? s.query : s.saved);
        }
    }

    /**
     * Keys of the command line.
     *
     * @param {KeyboardEvent} e
     */
    onKey(e) {
        const input = this.input;
        const value = input.value;
        const at = input.selectionStart ?? value.length;
        const ctrl = e.ctrlKey && !e.altKey && !e.metaKey;
        if (e.key !== 'Tab') {
            this.lastTab = null;
        }
        if (this.search) {
            if (ctrl && e.key === 'r') {
                e.preventDefault();
                this.search.from = this.search.index ?? this.search.from;
                this.findMatch();
                return;
            }
            if (e.key === 'Escape' || (ctrl && (e.key === 'g' || e.key === 'c'))) {
                e.preventDefault();
                this.endSearch(false);
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                const s = this.search;
                this.endSearch(true);
                if (s.index !== null) {
                    this.submit();
                }
                return;
            }
            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.key) || (ctrl && 'aeul'.includes(e.key))) {
                this.endSearch(true);
            } else {
                return;
            }
        }
        if (e.key === 'Enter') {
            e.preventDefault();
            this.submit();
            return;
        }
        if (e.key === 'Tab') {
            e.preventDefault();
            this.tab(value, at);
            return;
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (this.pos === this.history.length) {
                this.draft = value;
            }
            if (this.pos > 0) {
                this.pos--;
                this.setLine(this.history[this.pos]);
            }
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (this.pos < this.history.length) {
                this.pos++;
                this.setLine(this.pos === this.history.length ? this.draft : this.history[this.pos]);
            }
            return;
        }
        if (!ctrl) {
            return;
        }
        switch (e.key) {
            case 'c':
                if (input.selectionStart !== input.selectionEnd) {
                    // Copy of a selection works as usual.
                    return;
                }
                e.preventDefault();
                this.write(`${this.prompt}${value}^C\n`, 1, 'shelllab-echo');
                this.setLine('');
                this.pos = this.history.length;
                if (this.options.onInterrupt) {
                    this.options.onInterrupt();
                }
                break;
            case 'l':
                e.preventDefault();
                this.clear();
                break;
            case 'r':
                e.preventDefault();
                this.search = {query: '', from: this.history.length, index: null, saved: value};
                this.setLine('');
                this.findMatch();
                break;
            case 'a':
                e.preventDefault();
                input.setSelectionRange(0, 0);
                break;
            case 'e':
                e.preventDefault();
                input.setSelectionRange(value.length, value.length);
                break;
            case 'u':
                e.preventDefault();
                this.setLine(value.slice(at), 0);
                break;
            case 'k':
                e.preventDefault();
                this.setLine(value.slice(0, at), at);
                break;
            case 'w': {
                e.preventDefault();
                const left = value.slice(0, at).replace(/\S+\s*$/, '');
                this.setLine(left + value.slice(at), left.length);
                break;
            }
            default:
                break;
        }
    }

    /**
     * Tab: complete; a second Tab without progress lists the candidates.
     *
     * @param {string} value
     * @param {number} at cursor
     */
    tab(value, at) {
        if (!this.options.complete) {
            return;
        }
        const r = this.options.complete(value, at);
        const next = value.slice(0, r.start) + r.text + value.slice(r.end);
        if (next !== value) {
            this.setLine(next, r.start + r.text.length);
            this.lastTab = null;
            return;
        }
        if (r.candidates.length && this.lastTab === value) {
            this.write(`${this.prompt}${value}\n`, 1, 'shelllab-echo');
            this.write(`${r.candidates.join('  ')}\n`);
            this.lastTab = null;
            return;
        }
        this.lastTab = value;
    }

    /**
     * Send the command line.
     */
    submit() {
        const line = this.input.value;
        this.setLine('');
        this.options.onLine(line);
    }
}
