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
 * The colour theme button: light, dark and high contrast. The choice is kept in the browser under the key
 * codelab_theme, with the values vs, vs-dark and hc-black, the same as the CodeLab editor, so one choice follows the
 * student through every lab. Until a choice is made the lab follows the colour mode of Moodle (data-bs-theme on the
 * html tag, Moodle 5.3 and later): dark Moodle gives the dark theme, older Moodle gives light. The workspace gets
 * the attribute data-labtheme; styles.css turns it into colours.
 *
 * @module     filter_shelllab/theme-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const KEY = 'codelab_theme';
const THEMES = ['vs', 'vs-dark', 'hc-black'];
const ICON = 'M8 1.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13zM8 1.5v13';
const HALF = 'M8 1.5a6.5 6.5 0 0 1 0 13z';
const roots = new Set();
let current = null;

/**
 * The theme chosen in this browser; null when nothing valid was stored.
 *
 * @returns {?string}
 */
const chosen = () => {
    try {
        const value = window.localStorage.getItem(KEY);
        return THEMES.includes(value) ? value : null;
    } catch (e) {
        return null;
    }
};

/**
 * The theme that follows the colour mode of Moodle: dark when the page is dark, light otherwise.
 *
 * @returns {string}
 */
const fromMoodle = () => (document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'vs-dark' : 'vs');

/**
 * The theme to show: the own choice, else the one of Moodle.
 *
 * @returns {string}
 */
const stored = () => chosen() || fromMoodle();

let watching = false;

/**
 * Show a theme on every workspace of the page.
 *
 * @param {string} theme vs, vs-dark or hc-black
 */
const applyAll = (theme) => {
    current = theme;
    roots.forEach((entry) => {
        if (!entry.root.isConnected) {
            roots.delete(entry);
            return;
        }
        entry.root.dataset.labtheme = theme;
        // The own themes turn the colours round with a filter, so Bootstrap must stay light inside the workspace.
        entry.root.setAttribute('data-bs-theme', 'light');
        entry.paint(theme);
    });
};

/**
 * Put the icon in the button and name it.
 *
 * @param {HTMLButtonElement} button
 * @param {string} label what the button shows now and what a click does
 */
const setIcon = (button, label) => {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    const circle = document.createElementNS(NS, 'path');
    const half = document.createElementNS(NS, 'path');
    [[svg, {viewBox: '0 0 16 16', width: '14', height: '14', 'aria-hidden': 'true', focusable: 'false'}],
        [circle, {d: ICON, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round'}],
        [half, {d: HALF, fill: 'currentColor'}]].forEach(([element, list]) => {
        Object.entries(list).forEach(([name, value]) => element.setAttribute(name, value));
    });
    svg.append(circle, half);
    button.replaceChildren(svg);
    button.title = label;
    button.setAttribute('aria-label', label);
};

/**
 * A button that changes the colour theme of a workspace.
 *
 * @param {Object} options
 * @param {HTMLElement} options.root the workspace that gets the attribute data-labtheme
 * @param {string} options.label name of the button
 * @param {Object<string, string>} options.names names of the themes by value: vs, vs-dark and hc-black
 * @param {string} [options.className] classes of the button
 * @returns {HTMLButtonElement}
 */
export const themeButton = ({root, label, names, className = 'btn btn-outline-secondary btn-sm'}) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `${className} shelllab-theme-button`;
    button.dataset.action = 'theme';
    const entry = {
        root,
        paint: (theme) => setIcon(button, `${label}: ${names[theme]}`),
    };
    roots.add(entry);
    if (!watching && window.MutationObserver) {
        watching = true;
        new window.MutationObserver(() => {
            if (!chosen()) {
                applyAll(fromMoodle());
            }
        }).observe(document.documentElement, {attributes: true, attributeFilter: ['data-bs-theme']});
    }
    root.dataset.labtheme = current || stored();
    root.setAttribute('data-bs-theme', 'light');
    entry.paint(current || stored());
    button.addEventListener('click', () => {
        const next = THEMES[(THEMES.indexOf(current || stored()) + 1) % THEMES.length];
        try {
            window.localStorage.setItem(KEY, next);
        } catch (e) {
            // The choice is only not kept; it still applies to this page.
        }
        applyAll(next);
    });
    window.addEventListener('storage', (e) => {
        if (e.key === KEY) {
            applyAll(stored());
        }
    });
    return button;
};
