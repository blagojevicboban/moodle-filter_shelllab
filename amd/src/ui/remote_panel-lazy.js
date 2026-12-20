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
 * The Remote panel: issues, pull requests and workflow runs of the simulated GitHub, refreshed after every command.
 *
 * @module     filter_shelllab/ui/remote_panel-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import Templates from 'core/templates';
import {remoteOf} from '../engine/github-lazy';
import {activeRepo} from './git_graph-lazy';

/**
 * What the panel shows for the shell, or null without a remote.
 *
 * @param {Object} sh the Shell
 * @returns {Object|null} template context
 */
export const remoteContext = (sh) => {
    const repo = activeRepo(sh);
    const remote = repo ? remoteOf(sh, repo) : null;
    if (!remote) {
        return null;
    }
    const {hub} = remote;
    const protectedBranches = hub.protected.join(', ');
    return {
        slug: remote.slug,
        'protected': protectedBranches,
        hasprotected: protectedBranches !== '',
        issues: hub.issues.slice().reverse().map((i) => ({number: i.number, title: i.title, open: i.state === 'open',
            state: i.state, labels: i.labels.join(', ')})),
        prs: hub.prs.slice().reverse().map((p) => ({number: p.number, title: p.title, head: p.head, base: p.base,
            state: p.state, open: p.state === 'open', merged: p.state === 'merged',
            approved: p.reviews.some((r) => r.state === 'APPROVED')})),
        runs: hub.runs.slice().reverse().map((r) => ({id: r.id, workflow: r.workflow, branch: r.branch, event: r.event,
            passed: r.conclusion === 'success', conclusion: r.conclusion})),
    };
};

export class RemotePanel {
    /**
     * @param {HTMLElement} element the panel container
     * @param {Object} options
     * @param {boolean} [options.visible=true] initial toggle state
     */
    constructor(element, options) {
        this.element = element;
        this.visible = options.visible !== false;
        this.version = 0;
    }

    /**
     * Show or hide the panel.
     *
     * @param {Object} sh
     * @returns {boolean} the new state
     */
    toggle(sh) {
        this.visible = !this.visible;
        this.refresh(sh);
        return this.visible;
    }

    /**
     * Render the panel again from the state of the shell.
     *
     * @param {Object} sh
     * @returns {Promise<void>}
     */
    async refresh(sh) {
        const context = remoteContext(sh);
        if (!context || !this.visible) {
            this.element.hidden = true;
            return;
        }
        const version = ++this.version;
        const {html, js} = await Templates.renderForPromise('filter_shelllab/remote', context);
        if (version !== this.version) {
            return;
        }
        Templates.replaceNodeContents(this.element, html, js);
        this.element.hidden = false;
    }
}
