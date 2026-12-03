import { Board, placeFleetRandomly } from '../src/game/board.js';
import { HuntTargetAI } from '../src/game/ai.js';
import { createRng } from '../src/game/rng.js';
import { FLEET } from '../src/game/ships.js';

export function boardWith(placements) {
  const board = new Board();
  for (const [id, row, col, orientation] of placements) {
    board.place(FLEET.find((s) => s.id === id), row, col, orientation);
  }
  return board;
}

/** Let the AI fire at a board until the fleet is sunk. Returns the shot log. */
export function playOut(ai, board, maxShots = 100) {
  const log = [];
  while (!board.allSunk()) {
    if (log.length >= maxShots) throw new Error(`AI exceeded ${maxShots} shots`);
    const { row, col } = ai.nextShot();
    const result = board.receiveShot(row, col);
    ai.recordResult(row, col, result);
    log.push({ row, col, result });
  }
  return log;
}

export function randomGame(seed) {
  const board = placeFleetRandomly(new Board(), createRng(seed));
  const ai = new HuntTargetAI({ rng: createRng(seed * 7919 + 1) });
  return { board, ai, log: playOut(ai, board) };
}
