// Hunt-and-target opponent with a parity search pattern.
//
// Fairness: the AI never sees the opponent's board. Its only inputs are the
// fleet's ship lengths (public rules) and the result of each shot it fired
// ('miss' | 'hit' | 'sunk' + the sunk ship's length). Everything it knows is
// derived from that shot history. This module must not import board.js.

import { BOARD_SIZE, FLEET } from './ships.js';
import { pick } from './rng.js';

const UNKNOWN = 0;
const MISS = 1;
const HIT = 2; // hit, not yet attributed to a sunk ship
const SUNK = 3;

const AXES = [[0, 1], [1, 0]];
const NEIGHBORS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const OUTCOMES = new Set(['miss', 'hit', 'sunk']);

const inBounds = (r, c) => r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;

export class HuntTargetAI {
  #rng;
  #grid;
  #remaining;
  #pending = null;
  #shots = 0;

  constructor({ rng = Math.random, fleetLengths = FLEET.map((s) => s.length) } = {}) {
    this.#rng = rng;
    this.#remaining = [...fleetLengths];
    this.#grid = Array.from({ length: BOARD_SIZE }, () => new Array(BOARD_SIZE).fill(UNKNOWN));
  }

  get shotsFired() {
    return this.#shots;
  }

  /** 'target' while there are hits not yet explained by a sunk ship, else 'hunt'. */
  get mode() {
    return this.#unresolvedHits().length > 0 ? 'target' : 'hunt';
  }

  /** Smallest ship still afloat; the hunt pattern's spacing. */
  get huntSpacing() {
    return this.#remaining.length ? Math.min(...this.#remaining) : 1;
  }

  /** What the AI believes about a cell: 'unknown' | 'miss' | 'hit' | 'sunk'. */
  knowledgeAt(row, col) {
    return ['unknown', 'miss', 'hit', 'sunk'][this.#grid[row][col]];
  }

  nextShot() {
    if (this.#pending) throw new Error('Previous shot result not recorded yet');
    const candidates = this.#targetCandidates() ?? this.#huntCandidates();
    if (candidates.length === 0) throw new Error('No cells left to fire at');
    const [row, col] = pick(this.#rng, candidates);
    this.#pending = { row, col };
    return { row, col };
  }

  recordResult(row, col, result) {
    if (!this.#pending || this.#pending.row !== row || this.#pending.col !== col) {
      throw new Error(`Result for ${row},${col} does not match the AI's last shot`);
    }
    const outcome = result?.outcome;
    if (!OUTCOMES.has(outcome)) throw new Error(`Unknown outcome: ${outcome}`);
    this.#pending = null;
    this.#shots += 1;

    if (outcome === 'miss') {
      this.#grid[row][col] = MISS;
      return;
    }
    this.#grid[row][col] = HIT;
    if (outcome === 'sunk') {
      const length = result.ship?.length;
      if (!Number.isInteger(length)) throw new Error('Sunk result must include ship length');
      const i = this.#remaining.indexOf(length);
      if (i !== -1) this.#remaining.splice(i, 1);
      this.#markSunk(row, col, length);
    }
  }

  #unresolvedHits() {
    const hits = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) if (this.#grid[r][c] === HIT) hits.push([r, c]);
    }
    return hits;
  }

  #isUnknown(r, c) {
    return inBounds(r, c) && this.#grid[r][c] === UNKNOWN;
  }

  #isHit(r, c) {
    return inBounds(r, c) && this.#grid[r][c] === HIT;
  }

  // Target mode: extend the longest line of unresolved hits; if there is no
  // line yet, try the cells next to any unresolved hit.
  #targetCandidates() {
    const hits = this.#unresolvedHits();
    if (hits.length === 0) return null;

    let best = [];
    let bestLength = 1;
    for (const [r, c] of hits) {
      for (const [dr, dc] of AXES) {
        if (!this.#isHit(r + dr, c + dc) && !this.#isHit(r - dr, c - dc)) continue;
        let length = 1;
        let fr = r + dr, fc = c + dc;
        while (this.#isHit(fr, fc)) { fr += dr; fc += dc; length++; }
        let br = r - dr, bc = c - dc;
        while (this.#isHit(br, bc)) { br -= dr; bc -= dc; length++; }
        const ends = [[fr, fc], [br, bc]].filter(([er, ec]) => this.#isUnknown(er, ec));
        if (ends.length === 0) continue;
        if (length > bestLength) {
          best = ends;
          bestLength = length;
        } else if (length === bestLength) {
          best.push(...ends);
        }
      }
    }
    if (best.length) return dedupe(best);

    const neighbors = [];
    for (const [r, c] of hits) {
      for (const [dr, dc] of NEIGHBORS) {
        if (this.#isUnknown(r + dr, c + dc)) neighbors.push([r + dr, c + dc]);
      }
    }
    return neighbors.length ? dedupe(neighbors) : null;
  }

  // Hunt mode: every remaining ship covers at least one cell where
  // (row + col) % spacing === offset, so only those cells need searching.
  // Use the residue class that has already been searched the most.
  #huntCandidates() {
    const spacing = this.huntSpacing;
    const byOffset = Array.from({ length: spacing }, () => []);
    const unknown = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (this.#grid[r][c] !== UNKNOWN) continue;
        unknown.push([r, c]);
        byOffset[(r + c) % spacing].push([r, c]);
      }
    }
    const open = byOffset.filter((cells) => cells.length > 0);
    if (open.length === 0) return unknown;
    const fewest = Math.min(...open.map((cells) => cells.length));
    return pick(this.#rng, open.filter((cells) => cells.length === fewest));
  }

  // Work out which hit cells belong to the ship that just sank. The ship
  // contains the final shot and lies along a line of hits through it. Only
  // write off other cells when exactly one placement fits; otherwise keep them
  // as live hits so a damaged neighbour is never forgotten.
  #markSunk(row, col, length) {
    const options = [];
    for (const [dr, dc] of AXES) {
      const before = [];
      let r = row - dr, c = col - dc;
      while (this.#isHit(r, c)) { before.unshift([r, c]); r -= dr; c -= dc; }
      const after = [];
      r = row + dr; c = col + dc;
      while (this.#isHit(r, c)) { after.push([r, c]); r += dr; c += dc; }
      const cells = [...before, [row, col], ...after];
      const index = before.length;
      const first = Math.max(0, index - length + 1);
      const last = Math.min(index, cells.length - length);
      for (let start = first; start <= last; start++) {
        options.push(cells.slice(start, start + length));
      }
    }
    const sunkCells = options.length === 1 ? options[0] : [[row, col]];
    for (const [r, c] of sunkCells) this.#grid[r][c] = SUNK;
  }
}

function dedupe(cells) {
  const seen = new Set();
  return cells.filter(([r, c]) => {
    const k = r * BOARD_SIZE + c;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
