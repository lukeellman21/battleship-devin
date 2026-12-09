// Enemy intel: after a battle, a heat map of where the enemy's own shot
// results said your ships were likely to be. Built only from the computer's
// public results in the log, the same information the AI had.

import { ProbabilityAI } from './ai.js';
import { BOARD_SIZE, FLEET } from './ships.js';

const grid = () => Array.from({ length: BOARD_SIZE }, () => new Array(BOARD_SIZE).fill(0));

/**
 * Average, over the enemy's turns, of how likely each cell looked to hold a
 * ship just before each enemy shot. Scaled so the hottest cell is 1.
 */
export function intelHeat(log) {
  const analyst = new ProbabilityAI({ fleetLengths: FLEET.map((s) => s.length) });
  const heat = grid();
  const add = () => {
    const map = analyst.heatMap();
    const total = map ? map.flat().reduce((a, b) => a + b, 0) : 0;
    if (!total) return;
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) heat[r][c] += map[r][c] / total;
    }
  };
  let shots = 0;
  for (const e of log) {
    if (e.shooter !== 'computer') continue;
    add();
    analyst.observe(e.row, e.col, { outcome: e.outcome, ship: e.ship });
    shots += 1;
  }
  if (shots === 0) add();
  const max = Math.max(...heat.flat());
  return max > 0 ? heat.map((row) => row.map((v) => v / max)) : heat;
}

/**
 * 0-100: how cold your ships' cells were on the enemy's heat map. For each
 * ship cell, the share of the board that looked hotter; averaged.
 */
export function camouflageScore(heat, board) {
  const all = heat.flat();
  const cells = board.ships.flatMap((s) => s.cells);
  if (!cells.length) return 0;
  const share = cells.reduce((sum, [r, c]) => sum + all.filter((v) => v > heat[r][c]).length / all.length, 0);
  return Math.round((share / cells.length) * 100);
}
