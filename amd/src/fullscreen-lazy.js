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
 * Full screen for the ShellLab workspace: through the browser when it can, otherwise by covering the window.
 * Escape (or the button) goes back. As in the CodeLab and Algorithm plugins.
 *
 * @module     filter_shelllab/fullscreen-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const ON = 'shelllab-fullscreen';
const NOSCROLL = 'shelllab-noscroll';
const PATHS = {
    on: 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4',
    off: 'M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4',
};

/**
 * Put the icon in the button and name it (title and aria-label).
 *
 * @param {HTMLButtonElement} button
 * @param {boolean} full whether the workspace is on the whole screen
 * @param {string} label what the button does
 */
const setIcon = (button, full, label) => {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    const path = document.createElementNS(NS, 'path');
    const attrs = [[svg, {viewBox: '0 0 16 16', width: '14', height: '14', 'aria-hidden': 'true', focusable: 'false'}],
        [path, {d: full ? PATHS.off : PATHS.on, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6',
            'stroke-linecap': 'round', 'stroke-linejoin': 'round'}]];
    attrs.forEach(([e, list]) => Object.entries(list).forEach(([k, v]) => e.setAttribute(k, v)));
    svg.append(path);
    button.replaceChildren(svg);
    button.title = label;
    button.setAttribute('aria-label', label);
};

/**
 * A button that shows the workspace on the whole screen.
 *
 * @param {Object} options
 * @param {HTMLElement} options.root the element shown on the whole screen
 * @param {string} options.label name of the button (its title; the button shows an icon)
 * @param {string} options.exitLabel name of the button on the whole screen
 * @param {string} [options.className] classes of the button
 * @param {Function} [options.onChange] called with true or false after the size changed
 * @returns {HTMLButtonElement}
 */
export const fullscreenButton = ({root, label, exitLabel, className = 'btn btn-outline-secondary btn-sm', onChange = null}) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `${className} shelllab-fullscreen-button`;
    button.dataset.action = 'fullscreen';
    button.setAttribute('aria-pressed', 'false');
    setIcon(button, false, label);

    const apply = (on) => {
        root.classList.toggle(ON, on);
        document.documentElement.classList.toggle(NOSCROLL, on);
        setIcon(button, on, on ? exitLabel : label);
        button.setAttribute('aria-pressed', on ? 'true' : 'false');
        // Drawings and editors that follow the window size fit the new size.
        requestAnimationFrame(() => {
            window.dispatchEvent(new Event('resize'));
            if (onChange) {
                onChange(on);
            }
        });
    };
    button.addEventListener('click', () => {
        const on = !root.classList.contains(ON);
        if (on && root.requestFullscreen) {
            root.requestFullscreen().catch(() => null);
        } else if (!on && document.fullscreenElement === root) {
            document.exitFullscreen().catch(() => null);
        }
        apply(on);
    });
    // The browser's own way out (Escape, F11) ends ours too.
    document.addEventListener('fullscreenchange', () => {
        if (!document.fullscreenElement && root.classList.contains(ON)) {
            apply(false);
        }
    });
    // Covering the window (no browser full screen): Escape goes back.
    root.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && root.classList.contains(ON) && !document.fullscreenElement) {
            apply(false);
        }
    });
    return button;
};
