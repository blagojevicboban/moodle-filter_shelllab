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
 * The editor of nano and edit: a panel over the terminal; saving goes through the virtual file system, so permissions
 * and quotas apply, and the shell records the change for the replay of a quiz attempt.
 *
 * @module     filter_shelllab/ui/editor-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import Templates from 'core/templates';
import {yamlProblem} from '../engine/yaml-lazy';

/**
 * Open the editor.
 *
 * @param {HTMLElement} host element that receives the editor panel
 * @param {Object} edit {path, name, content, readonly, uid} from the shell
 * @param {Object} options
 * @param {Function} options.save (path, content, uid) => error message or null
 * @param {Function} options.t strings
 * @param {Function} options.onClose called after the editor closed
 * @returns {Promise<void>}
 */
export const openEditor = async(host, edit, options) => {
    const t = options.t;
    const {html, js} = await Templates.renderForPromise('filter_shelllab/editor', {
        name: edit.name,
        path: edit.path,
        readonly: !!edit.readonly,
    });
    Templates.replaceNodeContents(host, html, js);
    host.hidden = false;
    const panel = host.querySelector('[data-region="editor"]');
    const text = panel.querySelector('[data-region="editor-text"]');
    const status = panel.querySelector('[data-region="editor-status"]');
    text.value = edit.content;
    let saved = edit.content;
    let warned = false;
    const setStatus = (msg, error = false) => {
        status.textContent = msg;
        status.classList.toggle('shelllab-editor-error', error);
    };
    const save = () => {
        if (edit.readonly) {
            setStatus(t('editor_readonly'), true);
            return false;
        }
        const error = options.save(edit.path, text.value, edit.uid);
        if (error) {
            setStatus(error, true);
            return false;
        }
        saved = text.value;
        warned = false;
        const problem = /\.ya?ml$/.test(edit.path) ? yamlProblem(text.value) : '';
        if (problem) {
            setStatus(t('editor_yaml_problem', problem), true);
        } else {
            setStatus(t('editor_saved'));
        }
        return true;
    };
    const close = (force = false) => {
        if (!force && text.value !== saved && !warned) {
            warned = true;
            setStatus(t('editor_unsaved'), true);
            return;
        }
        host.hidden = true;
        host.replaceChildren();
        options.onClose();
    };
    panel.addEventListener('click', (e) => {
        const button = e.target.closest('[data-action]');
        if (!button) {
            return;
        }
        if (button.dataset.action === 'editor-save') {
            save();
            text.focus();
        } else if (button.dataset.action === 'editor-close') {
            close();
        }
    });
    text.addEventListener('keydown', (e) => {
        const ctrl = e.ctrlKey && !e.altKey && !e.metaKey;
        if (ctrl && (e.key === 's' || e.key === 'o')) {
            e.preventDefault();
            save();
        } else if ((ctrl && e.key === 'x') || e.key === 'Escape') {
            e.preventDefault();
            close();
        } else if (e.key === 'Tab' && !e.shiftKey) {
            // Tab inserts a tab character like in nano; Shift+Tab leaves the text area.
            e.preventDefault();
            const at = text.selectionStart;
            text.setRangeText('\t', at, text.selectionEnd, 'end');
        } else {
            warned = false;
        }
    });
    text.focus();
    text.setSelectionRange(0, 0);
};
