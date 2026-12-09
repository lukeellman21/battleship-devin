// Computer opponents: Easy (random), Normal (hunt and target with parity) and
// Hard (probability density).
//
// Fairness: no AI ever sees the opponent's board. Its only inputs are the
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

export const DIFFICULTIES = Object.freeze(['easy', 'normal', 'hard']);

/**
 * Shared bookkeeping: what the AI has learned from its own shots. Subclasses
 * only decide which unknown cells are worth firing at (`candidates()`).
 */
class ShotTrackingAI {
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

  get rng() {
    return this.#rng;
  }

  get shotsFired() {
    return this.#shots;
  }

  /** Lengths of the ships the AI has not sunk yet. */
  get remainingLengths() {
    return [...this.#remaining];
  }

  /** 'target' while there are hits not yet explained by a sunk ship, else 'hunt'. */
  get mode() {
    return this.unresolvedHits().length > 0 ? 'target' : 'hunt';
  }

  /** What the AI believes about a cell: 'unknown' | 'miss' | 'hit' | 'sunk'. */
  knowledgeAt(row, col) {
    return ['unknown', 'miss', 'hit', 'sunk'][this.#grid[row][col]];
  }

  isUnknown(r, c) {
    return inBounds(r, c) && this.#grid[r][c] === UNKNOWN;
  }

  isHit(r, c) {
    return inBounds(r, c) && this.#grid[r][c] === HIT;
  }

  unresolvedHits() {
    const hits = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) if (this.#grid[r][c] === HIT) hits.push([r, c]);
    }
    return hits;
  }

  unknownCells() {
    const cells = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) if (this.#grid[r][c] === UNKNOWN) cells.push([r, c]);
    }
    return cells;
  }

  /** Cells worth firing at next; one is picked at random. */
  candidates() {
    return this.unknownCells();
  }

  nextShot() {
    if (this.#pending) throw new Error('Previous shot result not recorded yet');
    const candidates = this.candidates();
    if (candidates.length === 0) throw new Error('No cells left to fire at');
    const [row, col] = pick(this.#rng, candidates);
    this.#pending = { row, col };
    return { row, col };
  }

  recordResult(row, col, result) {
    if (!this.#pending || this.#pending.row !== row || this.#pending.col !== col) {
      throw new Error(`Result for ${row},${col} does not match the AI's last shot`);
    }
    this.#checkOutcome(result);
    this.#pending = null;
    this.observe(row, col, result);
  }

  /**
   * Learn from a public shot result without having picked the shot, e.g. to
   * rebuild what the AI knew after a battle. Same inputs as recordResult.
   */
  observe(row, col, result) {
    this.#checkOutcome(result);
    if (!this.isUnknown(row, col)) throw new Error(`Cell ${row},${col} was already fired at`);
    const outcome = result.outcome;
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

  #checkOutcome(result) {
    if (!OUTCOMES.has(result?.outcome)) throw new Error(`Unknown outcome: ${result?.outcome}`);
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
      while (this.isHit(r, c)) { before.unshift([r, c]); r -= dr; c -= dc; }
      const after = [];
      r = row + dr; c = col + dc;
      while (this.isHit(r, c)) { after.push([r, c]); r += dr; c += dc; }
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

/** Easy: fires at any cell it has not tried yet. */
export class RandomAI extends ShotTrackingAI {}

/** Normal: hunt on a parity pattern, then target around hits. */
export class HuntTargetAI extends ShotTrackingAI {
  /** Smallest ship still afloat; the hunt pattern's spacing. */
  get huntSpacing() {
    const remaining = this.remainingLengths;
    return remaining.length ? Math.min(...remaining) : 1;
  }

  candidates() {
    return this.#targetCandidates() ?? this.#huntCandidates();
  }

  // Target mode: extend the longest line of unresolved hits; if there is no
  // line yet, try the cells next to any unresolved hit.
  #targetCandidates() {
    const hits = this.unresolvedHits();
    if (hits.length === 0) return null;

    let best = [];
    let bestLength = 1;
    for (const [r, c] of hits) {
      for (const [dr, dc] of AXES) {
        if (!this.isHit(r + dr, c + dc) && !this.isHit(r - dr, c - dc)) continue;
        let length = 1;
        let fr = r + dr, fc = c + dc;
        while (this.isHit(fr, fc)) { fr += dr; fc += dc; length++; }
        let br = r - dr, bc = c - dc;
        while (this.isHit(br, bc)) { br -= dr; bc -= dc; length++; }
        const ends = [[fr, fc], [br, bc]].filter(([er, ec]) => this.isUnknown(er, ec));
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
        if (this.isUnknown(r + dr, c + dc)) neighbors.push([r + dr, c + dc]);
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
    const unknown = this.unknownCells();
    for (const [r, c] of unknown) byOffset[(r + c) % spacing].push([r, c]);
    const open = byOffset.filter((cells) => cells.length > 0);
    if (open.length === 0) return unknown;
    const fewest = Math.min(...open.map((cells) => cells.length));
    return pick(this.rng, open.filter((cells) => cells.length === fewest));
  }
}

/**
 * Hard: for every ship still afloat, count each way it could still lie on the
 * board (not crossing a miss or a sunk cell) and fire where the most
 * placements overlap. While there are unresolved hits, only placements that
 * pass through them count, weighted by how many hits they explain.
 */
export class ProbabilityAI extends ShotTrackingAI {
  candidates() {
    const scores = this.heatMap();
    if (!scores) return this.unknownCells();
    let best = 0;
    let cells = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const score = scores[r][c];
        if (score > best) { best = score; cells = [[r, c]]; } else if (score === best && best > 0) cells.push([r, c]);
      }
    }
    return cells;
  }

  /**
   * How strongly each unknown cell is expected to hold a ship (placement
   * counts; 0 for cells already fired at), or null if no ship fits anywhere.
   */
  heatMap() {
    return this.#density(this.unresolvedHits().length > 0) ?? this.#density(false);
  }

  /** Placement-count grid over unknown cells, or null if nothing fits. */
  #density(throughHits) {
    const scores = Array.from({ length: BOARD_SIZE }, () => new Array(BOARD_SIZE).fill(0));
    let any = false;
    for (const length of this.remainingLengths) {
      for (const [dr, dc] of AXES) {
        for (let r = 0; r + dr * (length - 1) < BOARD_SIZE; r++) {
          for (let c = 0; c + dc * (length - 1) < BOARD_SIZE; c++) {
            let covered = 0;
            let open = true;
            for (let i = 0; i < length; i++) {
              const cr = r + dr * i, cc = c + dc * i;
              if (this.isHit(cr, cc)) covered++;
              else if (!this.isUnknown(cr, cc)) { open = false; break; }
            }
            if (!open || (throughHits && covered === 0) || covered === length) continue;
            const weight = throughHits ? HIT_WEIGHT ** covered : 1;
            for (let i = 0; i < length; i++) {
              const cr = r + dr * i, cc = c + dc * i;
              if (this.isUnknown(cr, cc)) { scores[cr][cc] += weight; any = true; }
            }
          }
        }
      }
    }
    return any ? scores : null;
  }
}

const HIT_WEIGHT = 8;

const AI_BY_DIFFICULTY = { easy: RandomAI, normal: HuntTargetAI, hard: ProbabilityAI };

export function createAI(difficulty = 'normal', options = {}) {
  const AI = AI_BY_DIFFICULTY[difficulty];
  if (!AI) throw new Error(`Unknown difficulty: ${difficulty}`);
  return new AI(options);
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
