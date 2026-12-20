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
 * The text graph of git log --graph: a port of the state machine of git's graph.c (2.43), without colours, and the
 * topological "graph order" that --graph implies.
 *
 * @module     filter_shelllab/engine/git_graph-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable complexity, max-depth */

const PADDING = 0;
const SKIP = 1;
const PRE_COMMIT = 2;
const COMMIT = 3;
const POST_MERGE = 4;
const COLLAPSING = 5;
const MERGE_CHARS = ['/', '|', '\\'];

/**
 * Sort commits in git's graph order: every commit after all its children; among the commits that are ready, the one
 * that became ready last comes first (a stack), and the starting tips keep the order of the date walk.
 *
 * @param {Object} repo
 * @param {string[]} dateOrder all commits to show, newest first
 * @returns {string[]}
 */
export const graphOrder = (repo, dateOrder) => {
    const indegree = new Map(dateOrder.map((id) => [id, 1]));
    for (const id of dateOrder) {
        for (const p of repo.objects.get(id).parents) {
            if (indegree.get(p)) {
                indegree.set(p, indegree.get(p) + 1);
            }
        }
    }
    // The stack is popped from the end; the first tip of the walk must come out first.
    const stack = dateOrder.filter((id) => indegree.get(id) === 1).reverse();
    const out = [];
    while (stack.length) {
        const id = stack.pop();
        for (const p of repo.objects.get(id).parents) {
            const n = indegree.get(p);
            if (!n) {
                continue;
            }
            indegree.set(p, n - 1);
            if (n - 1 === 1) {
                stack.push(p);
            }
        }
        indegree.set(id, 0);
        out.push(id);
    }
    return out;
};

/** The graph state of one git log run. */
export class Graph {
    /**
     * @param {Object} repo
     */
    constructor(repo) {
        this.repo = repo;
        this.commit = null;
        this.parents = [];
        this.numParents = 0;
        this.width = 0;
        this.expansionRow = 0;
        this.state = PADDING;
        this.prevState = PADDING;
        this.commitIndex = 0;
        this.prevCommitIndex = 0;
        this.mergeLayout = 0;
        this.edgesAdded = 0;
        this.prevEdgesAdded = 0;
        this.columns = [];
        this.newColumns = [];
        this.mapping = [];
        this.oldMapping = [];
        this.mappingSize = 0;
    }

    /**
     * Start the next commit.
     *
     * @param {string} id
     */
    update(id) {
        this.commit = id;
        this.parents = this.repo.objects.get(id).parents.slice();
        this.numParents = this.parents.length;
        this.prevCommitIndex = this.commitIndex;
        this.updateColumns();
        this.expansionRow = 0;
        if (this.state !== PADDING) {
            this.state = SKIP;
        } else if (this.needsPreCommitLine()) {
            this.state = PRE_COMMIT;
        } else {
            this.state = COMMIT;
        }
    }

    /**
     * Change the state, remembering the previous one.
     *
     * @param {number} s
     */
    setState(s) {
        this.prevState = this.state;
        this.state = s;
    }

    /**
     * @returns {boolean} the commit is drawn completely
     */
    isFinished() {
        return this.state === PADDING;
    }

    /**
     * @returns {number}
     */
    numExpansionRows() {
        return (this.numParents - 2) * 2;
    }

    /**
     * @returns {boolean}
     */
    needsPreCommitLine() {
        return this.numParents >= 3 && this.commitIndex < this.columns.length - 1 &&
            this.expansionRow < this.numExpansionRows();
    }

    /**
     * @param {string} id
     * @returns {number}
     */
    findNewColumn(id) {
        return this.newColumns.indexOf(id);
    }

    /**
     * @param {string} id
     * @param {number} idx column of the commit, -1 for other columns
     */
    insertIntoNewColumns(id, idx) {
        let i = this.findNewColumn(id);
        let mappingIdx;
        if (i < 0) {
            i = this.newColumns.length;
            this.newColumns.push(id);
        }
        if (this.numParents > 1 && idx > -1 && this.mergeLayout === -1) {
            const dist = idx - i;
            const shift = dist > 1 ? 2 * dist - 3 : 1;
            this.mergeLayout = dist > 0 ? 0 : 1;
            this.edgesAdded = this.numParents + this.mergeLayout - 2;
            mappingIdx = this.width + (this.mergeLayout - 1) * shift;
            this.width += 2 * this.mergeLayout;
        } else if (this.edgesAdded > 0 && i === this.mapping[this.width - 2]) {
            mappingIdx = this.width - 2;
            this.edgesAdded = -1;
        } else {
            mappingIdx = this.width;
            this.width += 2;
        }
        this.mapping[mappingIdx] = i;
    }

    /**
     * Work out the columns after the current commit.
     */
    updateColumns() {
        this.columns = this.newColumns;
        this.newColumns = [];
        const maxNew = this.columns.length + this.numParents;
        this.mappingSize = 2 * maxNew;
        this.mapping = new Array(this.mappingSize).fill(-1);
        this.width = 0;
        this.prevEdgesAdded = this.edgesAdded;
        this.edgesAdded = 0;
        let seenThis = false;
        let inColumns = true;
        for (let i = 0; i <= this.columns.length; i++) {
            let col;
            if (i === this.columns.length) {
                if (seenThis) {
                    break;
                }
                inColumns = false;
                col = this.commit;
            } else {
                col = this.columns[i];
            }
            if (col === this.commit) {
                seenThis = true;
                this.commitIndex = i;
                this.mergeLayout = -1;
                for (const p of this.parents) {
                    // Colours would change here (numParents > 1 or !inColumns); there are no colours.
                    void inColumns;
                    this.insertIntoNewColumns(p, i);
                }
                if (this.numParents === 0) {
                    this.width += 2;
                }
            } else {
                this.insertIntoNewColumns(col, -1);
            }
        }
        while (this.mappingSize > 1 && this.mapping[this.mappingSize - 1] < 0) {
            this.mappingSize--;
        }
    }

    /**
     * @returns {boolean} every branch line is in its final place
     */
    isMappingCorrect() {
        for (let i = 0; i < this.mappingSize; i++) {
            const target = this.mapping[i];
            if (target >= 0 && target !== Math.floor(i / 2)) {
                return false;
            }
        }
        return true;
    }

    /**
     * @param {string} line
     * @returns {string} the line padded to the width of the graph
     */
    pad(line) {
        return line.length < this.width ? line + ' '.repeat(this.width - line.length) : line;
    }

    /** @returns {string} */
    paddingLine() {
        return this.newColumns.map(() => '| ').join('');
    }

    /** @returns {string} */
    skipLine() {
        this.setState(this.needsPreCommitLine() ? PRE_COMMIT : COMMIT);
        return '...';
    }

    /** @returns {string} */
    preCommitLine() {
        let out = '';
        let seenThis = false;
        for (let i = 0; i < this.columns.length; i++) {
            const col = this.columns[i];
            if (col === this.commit) {
                seenThis = true;
                out += '|' + ' '.repeat(this.expansionRow);
            } else if (seenThis && this.expansionRow === 0) {
                out += this.prevState === POST_MERGE && this.prevCommitIndex < i ? '\\' : '|';
            } else if (seenThis && this.expansionRow > 0) {
                out += '\\';
            } else {
                out += '|';
            }
            out += ' ';
        }
        this.expansionRow++;
        if (!this.needsPreCommitLine()) {
            this.setState(COMMIT);
        }
        return out;
    }

    /** @returns {string} */
    octopus() {
        const dashed = this.numParents + this.mergeLayout - 3;
        let out = '';
        for (let i = 0; i < dashed; i++) {
            out += '-' + (i === dashed - 1 ? '.' : '-');
        }
        return out;
    }

    /** @returns {string} */
    commitLine() {
        let out = '';
        let seenThis = false;
        for (let i = 0; i <= this.columns.length; i++) {
            let col;
            if (i === this.columns.length) {
                if (seenThis) {
                    break;
                }
                col = this.commit;
            } else {
                col = this.columns[i];
            }
            if (col === this.commit) {
                seenThis = true;
                out += '*';
                if (this.numParents > 2) {
                    out += this.octopus();
                }
            } else if (seenThis && this.edgesAdded > 1) {
                out += '\\';
            } else if (seenThis && this.edgesAdded === 1) {
                out += this.prevState === POST_MERGE && this.prevEdgesAdded > 0 && this.prevCommitIndex < i ? '\\' : '|';
            } else if (this.prevState === COLLAPSING && this.oldMapping[2 * i + 1] === i && this.mapping[2 * i] < i) {
                out += '/';
            } else {
                out += '|';
            }
            out += ' ';
        }
        if (this.numParents > 1) {
            this.setState(POST_MERGE);
        } else if (this.isMappingCorrect()) {
            this.setState(PADDING);
        } else {
            this.setState(COLLAPSING);
        }
        return out;
    }

    /** @returns {string} */
    postMergeLine() {
        let out = '';
        let seenThis = false;
        let parentCol = false;
        const first = this.parents[0];
        for (let i = 0; i <= this.columns.length; i++) {
            let col;
            if (i === this.columns.length) {
                if (seenThis) {
                    break;
                }
                col = this.commit;
            } else {
                col = this.columns[i];
            }
            if (col === this.commit) {
                seenThis = true;
                let idx = this.mergeLayout;
                for (let j = 0; j < this.numParents; j++) {
                    out += MERGE_CHARS[idx];
                    if (idx === 2) {
                        if (this.edgesAdded > 0 || j < this.numParents - 1) {
                            out += ' ';
                        }
                    } else {
                        idx++;
                    }
                }
                if (this.edgesAdded === 0) {
                    out += ' ';
                }
            } else if (seenThis) {
                out += this.edgesAdded > 0 ? '\\ ' : '| ';
            } else {
                out += '|';
                if (this.mergeLayout !== 0 || i !== this.commitIndex - 1) {
                    out += parentCol ? '_' : ' ';
                }
            }
            if (col === first) {
                parentCol = true;
            }
        }
        this.setState(this.isMappingCorrect() ? PADDING : COLLAPSING);
        return out;
    }

    /** @returns {string} */
    collapsingLine() {
        let usedHorizontal = false;
        let horizontalEdge = -1;
        let horizontalEdgeTarget = -1;
        [this.mapping, this.oldMapping] = [this.oldMapping, this.mapping];
        for (let i = 0; i < this.mappingSize; i++) {
            this.mapping[i] = -1;
        }
        for (let i = 0; i < this.mappingSize; i++) {
            const target = this.oldMapping[i] ?? -1;
            if (target < 0) {
                continue;
            }
            if (target * 2 === i) {
                this.mapping[i] = target;
            } else if ((this.mapping[i - 1] ?? -1) < 0) {
                this.mapping[i - 1] = target;
                if (horizontalEdge === -1) {
                    horizontalEdge = i;
                    horizontalEdgeTarget = target;
                    for (let j = target * 2 + 3; j < i - 2; j += 2) {
                        this.mapping[j] = target;
                    }
                }
            } else if (this.mapping[i - 1] === target) {
                // Joins the branch line on the left: nothing to add.
            } else {
                this.mapping[i - 2] = target;
                if (horizontalEdge === -1) {
                    horizontalEdgeTarget = target;
                    horizontalEdge = i - 1;
                    for (let j = target * 2 + 3; j < i - 2; j += 2) {
                        this.mapping[j] = target;
                    }
                }
            }
        }
        this.oldMapping = this.mapping.slice();
        if ((this.mapping[this.mappingSize - 1] ?? -1) < 0) {
            this.mappingSize--;
        }
        let out = '';
        for (let i = 0; i < this.mappingSize; i++) {
            const target = this.mapping[i] ?? -1;
            if (target < 0) {
                out += ' ';
            } else if (target * 2 === i) {
                out += '|';
            } else if (target === horizontalEdgeTarget && i !== horizontalEdge - 1) {
                if (i !== target * 2 + 3) {
                    this.mapping[i] = -1;
                }
                usedHorizontal = true;
                out += '_';
            } else {
                if (usedHorizontal && i < horizontalEdge) {
                    this.mapping[i] = -1;
                }
                out += '/';
            }
        }
        if (this.isMappingCorrect()) {
            this.setState(PADDING);
        }
        return out;
    }

    /**
     * The next line of the graph.
     *
     * @returns {{text: string, commit: boolean}}
     */
    nextLine() {
        let text;
        let commit = false;
        switch (this.state) {
            case PADDING:
                text = this.paddingLine();
                break;
            case SKIP:
                text = this.skipLine();
                break;
            case PRE_COMMIT:
                text = this.preCommitLine();
                break;
            case COMMIT:
                text = this.commitLine();
                commit = true;
                break;
            case POST_MERGE:
                text = this.postMergeLine();
                break;
            default:
                text = this.collapsingLine();
                break;
        }
        return {text: this.pad(text), commit};
    }

    /**
     * A padding line for the extra lines of a commit (graph_padding_line).
     *
     * @returns {string}
     */
    padding() {
        if (this.state !== COMMIT) {
            return this.nextLine().text;
        }
        let out = '';
        for (const col of this.columns) {
            out += '|';
            out += col === this.commit && this.numParents > 2 ? ' '.repeat((this.numParents - 2) * 2) : ' ';
        }
        this.prevState = PADDING;
        return this.pad(out);
    }

    /**
     * Lines up to and including the commit line (graph_show_commit); the text of the commit follows the last one.
     *
     * @returns {string} lines ending with the prefix of the commit line (no newline after it)
     */
    showCommit() {
        let out = '';
        if (this.isFinished()) {
            return this.padding();
        }
        for (;;) {
            const l = this.nextLine();
            out += l.text;
            if (l.commit) {
                return out;
            }
            out += '\n';
        }
    }

    /**
     * The text of a commit with the graph before every line but the first, then the rest of the graph
     * (graph_show_commit_msg).
     *
     * @param {string} text
     * @returns {string}
     */
    commitMessage(text) {
        let out = '';
        const lines = text.split(/(?<=\n)/);
        lines.forEach((line, k) => {
            out += line;
            if (line.endsWith('\n') && k < lines.length - 1) {
                out += this.nextLine().text;
            }
        });
        if (!this.isFinished()) {
            const terminated = text.endsWith('\n');
            if (!terminated) {
                out += '\n';
            }
            out += this.remainder();
            if (terminated) {
                out += '\n';
            }
        }
        return out;
    }

    /**
     * Lines until the commit is drawn completely (graph_show_remainder), without the last newline.
     *
     * @returns {string}
     */
    remainder() {
        let out = '';
        if (this.isFinished()) {
            return out;
        }
        for (;;) {
            out += this.nextLine().text;
            if (this.isFinished()) {
                return out;
            }
            out += '\n';
        }
    }
}
