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
 * Thin entry point for ShellLab: loads the viewer bundle only when a ShellLab embed is present on the page.
 *
 * @module     filter_shelllab/viewer
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * Mount a ShellLab widget into an element.
 *
 * @param {HTMLElement} element the host element
 * @param {Object} config shelllab-v1 scenario
 * @param {Object} [options] mount options
 * @returns {Promise<Object>}
 */
export const mount = (element, config, options = {}) =>
    import('filter_shelllab/viewer-lazy').then((mod) => mod.mount(element, config, options));

/**
 * Mount every embedded exercise on the page.
 *
 * @param {Object} [work] class view and follow the teacher capabilities
 * @param {?Object} [tutor] Lab Tutor config (local_labtutor), null when off
 */
export const init = (work = {}, tutor = null) => {
    if (!document.querySelector('[data-shelllab]:not([data-shelllab-ready])')) {
        return;
    }
    import('filter_shelllab/viewer-lazy').then((mod) => {
        mod.init(work, tutor);
        return null;
    }).catch(() => null);
};
