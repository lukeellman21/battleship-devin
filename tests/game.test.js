import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, PLACEMENT, BATTLE, OVER, PLAYER, COMPUTER, SALVO } from '../src/game/game.js';
import { createRng } from '../src/game/rng.js';
import { FLEET, HORIZONTAL } from '../src/game/ships.js';

function battleGame(seed = 1) {
  const game = new Game({ rng: createRng(seed) });
  game.randomizePlayerFleet();
  assert.equal(game.startBattle(), true);
  return game;
}

const enemyShipCells = (game) => game.enemyBoard.ships.flatMap((s) => s.cells);
const enemyEmptyCells = (game) => {
  const taken = new Set(enemyShipCells(game).map(([r, c]) => `${r},${c}`));
  const cells = [];
  for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) if (!taken.has(`${r},${c}`)) cells.push([r, c]);
  return cells;
};

test('a new game starts in placement with a full hidden enemy fleet', () => {
  const game = new Game({ rng: createRng(1) });
  assert.equal(game.phase, PLACEMENT);
  assert.equal(game.enemyBoard.ships.length, FLEET.length);
  assert.equal(game.playerBoard.ships.length, 0);
  assert.equal(game.nextShipToPlace.id, 'carrier');
});

test('ships are placed in fleet order', () => {
  const game = new Game({ rng: createRng(1) });
  FLEET.forEach((spec, i) => {
    assert.equal(game.nextShipToPlace.id, spec.id);
    assert.ok(game.placeShip(i * 2, 0, HORIZONTAL));
  });
  assert.equal(game.nextShipToPlace, null);
  assert.equal(game.placeShip(9, 0, HORIZONTAL), null);
});

test('invalid placements are refused without consuming the ship', () => {
  const game = new Game({ rng: createRng(1) });
  assert.equal(game.placeShip(0, 7, HORIZONTAL), null);
  assert.equal(game.nextShipToPlace.id, 'carrier');
  game.placeShip(0, 0, HORIZONTAL);
  assert.equal(game.placeShip(0, 2, HORIZONTAL), null, 'overlap');
  assert.equal(game.nextShipToPlace.id, 'battleship');
});

test('battle cannot start until every ship is placed', () => {
  const game = new Game({ rng: createRng(1) });
  game.placeShip(0, 0, HORIZONTAL);
  assert.equal(game.startBattle(), false);
  assert.equal(game.phase, PLACEMENT);
});

test('clear and randomize reset the player fleet during placement only', () => {
  const game = new Game({ rng: createRng(1) });
  game.randomizePlayerFleet();
  assert.equal(game.playerBoard.ships.length, 5);
  game.clearPlayerFleet();
  assert.equal(game.playerBoard.ships.length, 0);
  game.randomizePlayerFleet();
  game.startBattle();
  const before = game.playerBoard;
  game.clearPlayerFleet();
  game.randomizePlayerFleet();
  assert.equal(game.playerBoard, before);
});

test('nobody can fire during placement', () => {
  const game = new Game({ rng: createRng(1) });
  assert.equal(game.playerFire(0, 0), null);
  assert.equal(game.computerFire(), null);
});

test('turns alternate between player and computer', () => {
  const game = battleGame();
  const [r, c] = enemyEmptyCells(game)[0];
  assert.equal(game.turn, PLAYER);
  assert.equal(game.computerFire(), null, 'computer cannot fire on the player turn');
  assert.deepEqual(game.playerFire(r, c), { row: r, col: c, outcome: 'miss' });
  assert.equal(game.turn, COMPUTER);
  assert.equal(game.playerFire(...enemyEmptyCells(game)[1]), null, 'player cannot fire twice');
  assert.ok(game.computerFire());
  assert.equal(game.turn, PLAYER);
});

test('a hit does not grant an extra turn', () => {
  const game = battleGame();
  const [r, c] = enemyShipCells(game)[0];
  assert.equal(game.playerFire(r, c).outcome, 'hit');
  assert.equal(game.turn, COMPUTER);
});

test('firing at an already-targeted cell is refused and keeps the turn', () => {
  const game = battleGame();
  const [r, c] = enemyEmptyCells(game)[0];
  game.playerFire(r, c);
  game.computerFire();
  assert.equal(game.canPlayerFire(r, c), false);
  assert.equal(game.playerFire(r, c), null);
  assert.equal(game.turn, PLAYER);
});

test('out-of-bounds shots are refused', () => {
  const game = battleGame();
  assert.equal(game.playerFire(10, 0), null);
  assert.equal(game.playerFire(-1, 3), null);
  assert.equal(game.turn, PLAYER);
});

test('sinking the last enemy ship wins and ends the game', () => {
  const game = battleGame(3);
  const targets = enemyShipCells(game);
  let last;
  for (const [r, c] of targets) {
    last = game.playerFire(r, c);
    if (game.phase === OVER) break;
    game.computerFire();
    assert.notEqual(game.phase, OVER, 'computer should not win this fast');
  }
  assert.equal(last.outcome, 'sunk');
  assert.equal(game.phase, OVER);
  assert.equal(game.winner, PLAYER);
  assert.equal(game.computerFire(), null, 'no moves after the game ends');
  assert.equal(game.playerFire(...enemyEmptyCells(game)[0]), null);
});

test('the computer wins if it sinks the player fleet first', () => {
  const game = battleGame(4);
  const misses = enemyEmptyCells(game);
  let i = 0;
  while (game.phase === BATTLE) {
    game.playerFire(...misses[i++]);
    game.computerFire();
  }
  assert.equal(game.winner, COMPUTER);
  assert.ok(game.playerBoard.allSunk());
  assert.ok(game.ai.shotsFired <= 100, 'per-player cap: the computer fired at most 100 shots');
});

test('the computer only receives the public shot result', () => {
  const game = battleGame(5);
  const received = [];
  const real = game.ai;
  game.ai = {
    nextShot: () => real.nextShot(),
    recordResult: (row, col, result) => {
      received.push(result);
      real.recordResult(row, col, result);
    },
  };
  const misses = enemyEmptyCells(game);
  let i = 0;
  while (game.phase === BATTLE) {
    game.playerFire(...misses[i++]);
    game.computerFire();
  }
  assert.ok(received.length > 0);
  for (const result of received) {
    assert.ok(['miss', 'hit', 'sunk'].includes(result.outcome));
    const allowed = result.outcome === 'sunk' ? ['outcome', 'ship'] : ['outcome'];
    assert.deepEqual(Object.keys(result).sort(), allowed);
    if (result.ship) assert.deepEqual(Object.keys(result.ship).sort(), ['length', 'name']);
  }
});

test('full games always end with exactly one winner', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const game = battleGame(seed);
    const rng = createRng(seed + 1000);
    const cells = [];
    for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) cells.push([r, c]);
    while (game.phase === BATTLE) {
      const [r, c] = cells.splice(Math.floor(rng() * cells.length), 1)[0];
      assert.ok(game.playerFire(r, c));
      game.computerFire();
    }
    assert.ok([PLAYER, COMPUTER].includes(game.winner));
    const loserBoard = game.winner === PLAYER ? game.enemyBoard : game.playerBoard;
    const winnerBoard = game.winner === PLAYER ? game.playerBoard : game.enemyBoard;
    assert.ok(loserBoard.allSunk());
    assert.equal(winnerBoard.allSunk(), false);
  }
});

// --- Placement by ship, options and salvo -----------------------------------

test('any unplaced ship can be placed, picked up and placed again', () => {
  const game = new Game({ rng: createRng(1) });
  assert.ok(game.placeShip(0, 0, HORIZONTAL, 'destroyer'));
  assert.equal(game.placeShip(5, 5, HORIZONTAL, 'destroyer'), null, 'already placed');
  assert.equal(game.nextShipToPlace.id, 'carrier');
  assert.equal(game.removeShip('destroyer').id, 'destroyer');
  assert.equal(game.removeShip('destroyer'), null);
  assert.ok(game.placeShip(0, 0, HORIZONTAL, 'carrier'), 'freed cells can be reused');
  assert.equal(game.placeShip(9, 9, HORIZONTAL, 'kraken'), null);
  game.randomizePlayerFleet();
  game.startBattle();
  assert.equal(game.removeShip('carrier'), null, 'ships are fixed once the battle starts');
});

test('difficulty and rules can change before the battle only', () => {
  const game = new Game({ rng: createRng(1) });
  assert.equal(game.ai.constructor.name, 'HuntTargetAI');
  assert.equal(game.setOptions({ difficulty: 'easy' }), true);
  assert.equal(game.ai.constructor.name, 'RandomAI');
  assert.equal(game.setOptions({ difficulty: 'hard', rules: SALVO }), true);
  assert.equal(game.ai.constructor.name, 'ProbabilityAI');
  assert.equal(game.rules, SALVO);
  assert.throws(() => game.setOptions({ rules: 'chess' }), /Unknown rules/);
  game.randomizePlayerFleet();
  game.startBattle();
  assert.equal(game.setOptions({ difficulty: 'easy' }), false);
  assert.equal(game.difficulty, 'hard');
});

test('salvo: each side fires one shot per ship it has afloat', () => {
  const game = new Game({ rng: createRng(8), rules: SALVO });
  game.randomizePlayerFleet();
  game.startBattle();
  const misses = enemyEmptyCells(game);
  assert.equal(game.shotsLeft, 5);
  for (let i = 0; i < 4; i++) {
    game.playerFire(...misses.shift());
    assert.equal(game.turn, PLAYER, `shot ${i + 1} keeps the turn`);
  }
  game.playerFire(...misses.shift());
  assert.equal(game.turn, COMPUTER);
  assert.equal(game.shotsLeft, 5);
  for (let i = 0; i < 5; i++) assert.ok(game.computerFire());
  assert.equal(game.computerFire(), null, 'the computer volley is over');
  assert.equal(game.turn, PLAYER);
  assert.deepEqual([...new Set(game.log.map((e) => e.volley))], [1, 2]);
});

test('salvo: losing a ship shrinks the next volley', () => {
  const game = new Game({ rng: createRng(9), rules: SALVO });
  game.randomizePlayerFleet();
  game.startBattle();
  const destroyer = game.enemyBoard.ships.find((s) => s.id === 'destroyer');
  for (const [r, c] of destroyer.cells) game.playerFire(r, c);
  const misses = enemyEmptyCells(game);
  while (game.turn === PLAYER) game.playerFire(...misses.shift());
  assert.equal(game.shotsPerTurn(COMPUTER), 4);
  assert.equal(game.shotsLeft, 4, 'the computer lost its Destroyer, so it fires 4');
});

test('salvo: full games end with one winner and no one fires out of turn', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const game = new Game({ rng: createRng(seed), rules: SALVO, difficulty: 'hard' });
    game.randomizePlayerFleet();
    game.startBattle();
    const cells = enemyEmptyCells(game).concat(enemyShipCells(game));
    while (game.phase === BATTLE) {
      if (game.turn === PLAYER) {
        assert.equal(game.computerFire(), null);
        assert.ok(game.playerFire(...cells.shift()));
      } else {
        assert.equal(game.playerFire(...cells[0]), null);
        assert.ok(game.computerFire());
      }
    }
    assert.ok([PLAYER, COMPUTER].includes(game.winner));
    assert.ok(game.shotStats(COMPUTER).shots <= 100);
  }
});

test('the battle log records every shot in order', () => {
  const game = battleGame(6);
  const [r, c] = enemyShipCells(game)[0];
  game.playerFire(r, c);
  game.computerFire();
  assert.equal(game.log.length, 2);
  assert.deepEqual(game.log[0], { volley: 1, shooter: PLAYER, row: r, col: c, outcome: 'hit' });
  assert.equal(game.log[1].shooter, COMPUTER);
  assert.equal(game.log[1].volley, 2);
  assert.deepEqual(game.shotStats(PLAYER), { shots: 1, hits: 1 });
});
