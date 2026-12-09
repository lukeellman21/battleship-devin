import { Board, placeFleetRandomly } from '../src/game/board.js';
import { HuntTargetAI } from '../src/game/ai.js';
import { createRng, randomInt } from '../src/game/rng.js';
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

/** Pack the whole fleet into the top-left 6x6 corner so ships crowd and touch. */
export function crowdedBoard(seed, size = 6) {
  const rng = createRng(seed);
  const board = new Board();
  for (const spec of FLEET) {
    for (;;) {
      const orientation = rng() < 0.5 ? 'horizontal' : 'vertical';
      const row = randomInt(rng, size);
      const col = randomInt(rng, size);
      const end = (orientation === 'horizontal' ? col : row) + spec.length;
      if (end <= size && board.canPlace(spec.length, row, col, orientation)) {
        board.place(spec, row, col, orientation);
        break;
      }
    }
  }
  return board;
}

/**
 * Play a started Game to the end. The player fires at `targets` ([row, col]
 * pairs) in order; the computer takes its own turns.
 */
export function playGame(game, targets) {
  let i = 0;
  while (game.phase === 'battle') {
    if (game.turn === 'player') {
      const [r, c] = targets[i++];
      if (!game.playerFire(r, c)) throw new Error(`Rejected shot ${r},${c}`);
    } else {
      game.computerFire();
    }
  }
  return game;
}

/** Every enemy ship cell first (a perfect game), then the rest of the board. */
export function winningTargets(game) {
  const ships = game.enemyBoard.ships.flatMap((s) => s.cells);
  const seen = new Set(ships.map(([r, c]) => `${r},${c}`));
  const rest = [];
  for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) if (!seen.has(`${r},${c}`)) rest.push([r, c]);
  return [...ships, ...rest];
}

/** Every empty enemy cell first, so the computer usually wins. */
export function losingTargets(game) {
  const ships = new Set(game.enemyBoard.ships.flatMap((s) => s.cells).map(([r, c]) => `${r},${c}`));
  const water = [];
  for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) if (!ships.has(`${r},${c}`)) water.push([r, c]);
  return [...water, ...game.enemyBoard.ships.flatMap((s) => s.cells)];
}
