import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game, COMPUTER } from '../src/game/game.js';
import { intelHeat, camouflageScore } from '../src/game/intel.js';
import { boardWith, playGame, losingTargets } from './helpers.js';

function finishedGame(seed, difficulty = 'normal') {
  const game = new Game({ seed, difficulty });
  game.randomizePlayerFleet();
  game.startBattle();
  return playGame(game, losingTargets(game));
}

test('intel module never reads the boards or the game', () => {
  const source = readFileSync(new URL('../src/game/intel.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from '\.\/(board|game)\.js'/);
});

test('the heat map is built only from the computer\'s public shot results', () => {
  const game = finishedGame(21);
  const publicOnly = game.log
    .filter((e) => e.shooter === COMPUTER)
    .map(({ shooter, row, col, outcome, ship }) => ({ shooter, row, col, outcome, ...(ship ? { ship: { length: ship.length } } : {}) }));
  assert.deepEqual(intelHeat(game.log), intelHeat(publicOnly));
});

test('heat is scaled to 0..1 with the hottest cell at 1', () => {
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const heat = intelHeat(finishedGame(33, difficulty).log);
    const flat = heat.flat();
    assert.equal(flat.length, 100);
    assert.ok(flat.every((v) => v >= 0 && v <= 1));
    assert.equal(Math.max(...flat), 1);
  }
});

test('before any enemy shot, the centre looks likelier than the corners', () => {
  const heat = intelHeat([]);
  assert.ok(heat[4][4] > heat[0][0]);
  assert.equal(heat[0][0], heat[9][9]);
});

test('a hit makes its neighbours hotter than distant cells', () => {
  const heat = intelHeat([
    { shooter: COMPUTER, row: 5, col: 5, outcome: 'hit' },
    { shooter: COMPUTER, row: 0, col: 0, outcome: 'miss' },
  ]);
  assert.ok(heat[5][6] > heat[9][0]);
});

test('camouflage is high for ships in cold water and low in hot water', () => {
  const board = boardWith([
    ['carrier', 0, 0, 'horizontal'],
    ['battleship', 1, 0, 'horizontal'],
    ['cruiser', 2, 0, 'horizontal'],
    ['submarine', 3, 0, 'horizontal'],
    ['destroyer', 4, 0, 'horizontal'],
  ]);
  const shipCells = new Set(board.ships.flatMap((s) => s.cells).map(([r, c]) => `${r},${c}`));
  const cold = Array.from({ length: 10 }, (_, r) => Array.from({ length: 10 }, (_, c) => (shipCells.has(`${r},${c}`) ? 0 : 1)));
  const hot = cold.map((row) => row.map((v) => 1 - v));
  assert.equal(camouflageScore(cold, board), 83);
  assert.equal(camouflageScore(hot, board), 0);
});
