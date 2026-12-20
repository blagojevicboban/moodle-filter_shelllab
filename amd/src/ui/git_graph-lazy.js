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
 * Live SVG Git commit graph panel, refreshed after every command.
 *
 * @module     filter_shelllab/ui/git_graph-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {compareBytes} from '../engine/vfs-lazy';
import {findRepo} from '../engine/git_engine-lazy';
import {graphOrder} from '../engine/git_graph-lazy';

const SVG_NS = 'http://www.w3.org/2000/svg';
const COLORS = ['#0d6efd', '#198754', '#d63384', '#fd7e14', '#6f42c1', '#0dcaf0'];
const ROW_H = 28;
const COL_W = 18;
const PAD_X = 14;
const PAD_Y = 16;
const MAX_COMMITS = 60;

/**
 * Find the active non-bare repository for the shell (current directory first, otherwise first repo).
 *
 * @param {Object} sh
 * @returns {Object|null}
 */
export const activeRepo = (sh) => {
    const here = findRepo(sh, sh.cwd);
    if (here && !here.bare) {
        return here;
    }
    for (const [root, repo] of sh.repos) {
        if (!repo.bare && sh.vfs.exists(`${root === '/' ? '' : root}/.git`, '/', false)) {
            return repo;
        }
    }
    return null;
};

/**
 * Compute commit rows, branch lanes, edges and ref badges for a repository.
 *
 * @param {Object} repo
 * @returns {{nodes: Array<Object>, edges: Array<Object>, cols: number}}
 */
export const layoutGraph = (repo) => {
    const headId = repo.headCommit();
    const starts = [];
    if (headId) {
        starts.push(headId);
    }
    for (const r of [...repo.refs.keys()].sort(compareBytes)) {
        const id = repo.peel(repo.refs.get(r));
        if (id && repo.objects.get(id)?.type === 'commit') {
            starts.push(id);
        }
    }
    if (!starts.length) {
        return {nodes: [], edges: [], cols: 1};
    }
    const ids = graphOrder(repo, repo.walk(starts)).slice(0, MAX_COMMITS);
    const rowOf = new Map(ids.map((id, i) => [id, i]));
    const currentRef = repo.head.ref || null;
    const refBadges = (id) => {
        const badges = [];
        if (id === headId) {
            badges.push({kind: 'head', label: repo.head.detached ? 'HEAD' : `HEAD -> ${repo.branch()}`});
        }
        const refs = [...repo.refs.keys()].filter((r) => repo.peel(repo.refs.get(r)) === id && r !== currentRef)
            .sort(compareBytes);
        for (const r of refs) {
            if (r.startsWith('refs/heads/')) {
                badges.push({kind: 'branch', label: r.slice(11)});
            } else if (r.startsWith('refs/tags/')) {
                badges.push({kind: 'tag', label: r.slice(10)});
            } else if (r.startsWith('refs/remotes/')) {
                badges.push({kind: 'remote', label: r.slice(13)});
            }
        }
        return badges;
    };

    const lanes = [];
    let maxCol = 0;
    const nodes = [];
    const colOf = new Map();

    const alloc = (target) => {
        const idx = lanes.indexOf(null);
        if (idx >= 0) {
            lanes[idx] = target;
            return idx;
        }
        lanes.push(target);
        return lanes.length - 1;
    };

    ids.forEach((id, row) => {
        let col = lanes.indexOf(id);
        if (col < 0) {
            col = alloc(id);
        }
        for (let k = col + 1; k < lanes.length; k++) {
            if (lanes[k] === id) {
                lanes[k] = null;
            }
        }
        maxCol = Math.max(maxCol, col);
        colOf.set(id, col);
        const c = repo.objects.get(id);
        const parents = c.parents.filter((p) => rowOf.has(p));
        if (parents.length) {
            const p0 = parents[0];
            lanes[col] = lanes.includes(p0) ? null : p0;
            for (let i = 1; i < parents.length; i++) {
                const pk = parents[i];
                if (!lanes.includes(pk)) {
                    const pc = alloc(pk);
                    maxCol = Math.max(maxCol, pc);
                }
            }
        } else {
            lanes[col] = null;
        }
        while (lanes.length && lanes[lanes.length - 1] === null) {
            lanes.pop();
        }
        nodes.push({
            id,
            'short': repo.short(id),
            subject: c.message.split('\n')[0],
            row,
            col,
            isHead: id === headId,
            badges: refBadges(id),
            parents,
        });
    });

    const edges = [];
    for (const n of nodes) {
        n.parents.forEach((pid, idx) => {
            const toRow = rowOf.get(pid);
            const toCol = colOf.get(pid);
            edges.push({fromRow: n.row, fromCol: n.col, toRow, toCol, colorCol: idx === 0 ? n.col : toCol});
        });
    }
    return {nodes, edges, cols: maxCol + 1};
};

const svgEl = (tag, attrs = {}) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
    }
    return el;
};

/** The live Git commit graph panel. */
export class GitGraph {
    /**
     * @param {HTMLElement} element the panel container
     * @param {Object} options
     * @param {Function} options.t string lookup
     * @param {boolean} [options.visible=true] initial toggle state
     */
    constructor(element, options) {
        this.element = element;
        this.t = options.t;
        this.visible = options.visible !== false;
    }

    /**
     * Toggle user visibility and re-render.
     *
     * @param {Object} sh
     * @returns {boolean} new visibility
     */
    toggle(sh) {
        this.visible = !this.visible;
        this.refresh(sh);
        return this.visible;
    }

    /**
     * Re-render the SVG graph for the active repository.
     *
     * @param {Object} sh
     */
    refresh(sh) {
        const repo = activeRepo(sh);
        if (!repo || !this.visible) {
            this.element.hidden = true;
            return;
        }
        this.element.hidden = false;
        const {nodes, edges, cols} = layoutGraph(repo);
        const head = document.createElement('div');
        head.className = 'shelllab-graph-head';
        head.textContent = this.t('gitgraph');
        if (!nodes.length) {
            const empty = document.createElement('p');
            empty.className = 'shelllab-graph-empty';
            empty.textContent = this.t('gitgraph_empty');
            this.element.replaceChildren(head, empty);
            return;
        }
        const graphW = PAD_X * 2 + Math.max(1, cols) * COL_W;
        const height = PAD_Y * 2 + Math.max(0, nodes.length - 1) * ROW_H + 10;
        let maxTextX = graphW + 220;
        const svg = svgEl('svg', {
            'class': 'shelllab-graph-svg',
            role: 'img',
            'aria-label': this.t('gitgraph_aria', nodes.length),
        });
        const xOf = (c) => PAD_X + c * COL_W;
        const yOf = (r) => PAD_Y + r * ROW_H;

        for (const e of edges) {
            const x1 = xOf(e.fromCol);
            const y1 = yOf(e.fromRow);
            const x2 = xOf(e.toCol);
            const y2 = yOf(e.toRow);
            const color = COLORS[e.colorCol % COLORS.length];
            const midY = (y1 + y2) / 2;
            const d = x1 === x2 ? `M ${x1} ${y1} L ${x2} ${y2}` : `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
            svg.appendChild(svgEl('path', {d, stroke: color, 'stroke-width': 2, fill: 'none', 'class': 'shelllab-graph-edge'}));
        }

        for (const n of nodes) {
            const cx = xOf(n.col);
            const cy = yOf(n.row);
            const color = COLORS[n.col % COLORS.length];
            if (n.isHead) {
                svg.appendChild(svgEl('circle', {cx, cy, r: 7, fill: 'none', stroke: color, 'stroke-width': 2}));
            }
            svg.appendChild(svgEl('circle', {cx, cy, r: 4.5, fill: color, 'class': 'shelllab-graph-node'}));

            let tx = graphW + 4;
            const hashText = svgEl('text', {x: tx, y: cy + 4, 'class': 'shelllab-graph-hash'});
            hashText.textContent = n.short;
            svg.appendChild(hashText);
            tx += n.short.length * 7.2 + 6;

            for (const b of n.badges) {
                const bw = b.label.length * 6.8 + 10;
                svg.appendChild(svgEl('rect', {
                    x: tx, y: cy - 8, width: bw, height: 16, rx: 3,
                    'class': `shelllab-graph-badge shelllab-graph-badge-${b.kind}`,
                }));
                const bt = svgEl('text', {
                    x: tx + 5, y: cy + 4, 'class': `shelllab-graph-badge-text shelllab-graph-text-${b.kind}`,
                });
                bt.textContent = b.label;
                svg.appendChild(bt);
                tx += bw + 5;
            }

            const subj = n.subject.length > 36 ? `${n.subject.slice(0, 35)}…` : n.subject;
            const subjText = svgEl('text', {x: tx, y: cy + 4, 'class': 'shelllab-graph-subject'});
            subjText.textContent = subj;
            svg.appendChild(subjText);
            maxTextX = Math.max(maxTextX, tx + subj.length * 7 + 12);
        }

        svg.setAttribute('width', String(Math.ceil(maxTextX)));
        svg.setAttribute('height', String(height));
        svg.setAttribute('viewBox', `0 0 ${Math.ceil(maxTextX)} ${height}`);
        this.element.replaceChildren(head, svg);
    }
}
