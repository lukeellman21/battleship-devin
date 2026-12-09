import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, BATTLE, OVER, COMPUTER, PLAYER, SALVO } from '../src/game/game.js';
import { HORIZONTAL, VERTICAL } from '../src/game/ships.js';

const snapshot = (game) => ({
  phase: game.phase,
  turn: game.turn,
  shotsLeft: game.shotsLeft,
  winner: game.winner,
  rules: game.rules,
  difficulty: game.difficulty,
  log: game.log,
  player: game.playerBoard.ships.map((s) => [s.id, s.cells, s.hits]),
  enemy: game.enemyBoard.ships.map((s) => [s.id, s.cells, s.hits]),
});

const roundTrip = (game) => Game.fromJSON(JSON.parse(JSON.stringify(game)));

function playSome(game, shots) {
  for (let i = 0; i < shots && game.phase === BATTLE; i++) {
    if (game.turn === COMPUTER) { game.computerFire(); continue; }
    for (let k = 0; k < 100; k++) {
      if (game.playerFire(Math.floor(k / 10), (k * 3) % 10)) break;
    }
  }
}

test('a saved game restores to the same boards, turn, log and AI memory', () => {
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const game = new Game({ seed: 99, difficulty });
    game.placeShip(0, 0, HORIZONTAL);
    game.removeShip('carrier');
    game.randomizePlayerFleet();
    game.startBattle();
    playSome(game, 31);
    const restored = roundTrip(game);
    assert.deepEqual(snapshot(restored), snapshot(game), difficulty);
    assert.deepEqual(restored.history, game.history, 'replay does not duplicate history');
    // The AI picks up exactly where it left off.
    if (game.turn === PLAYER) {
      const [r, c] = [...Array(100).keys()].map((k) => [Math.floor(k / 10), k % 10])
        .find(([r, c]) => game.canPlayerFire(r, c));
      game.playerFire(r, c);
      restored.playerFire(r, c);
    }
    assert.deepEqual(restored.computerFire(), game.computerFire(), `${difficulty}: next AI shot`);
  }
});

test('saving works mid-placement and keeps option changes', () => {
  const game = new Game({ seed: 7 });
  game.setOptions({ difficulty: 'hard', rules: SALVO });
  game.placeShip(2, 2, VERTICAL, 'destroyer');
  const restored = roundTrip(game);
  assert.deepEqual(snapshot(restored), snapshot(game));
  assert.equal(restored.ai.constructor.name, 'ProbabilityAI');
});

test('a finished game round-trips with its winner', () => {
  const game = new Game({ seed: 3 });
  game.randomizePlayerFleet();
  game.startBattle();
  playSome(game, 400);
  assert.equal(game.phase, OVER);
  assert.deepEqual(snapshot(roundTrip(game)), snapshot(game));
});

test('invalid or tampered saves are rejected', () => {
  assert.throws(() => Game.fromJSON(null), /Unrecognised/);
  assert.throws(() => Game.fromJSON({ version: 99, seed: 1, history: [] }), /Unrecognised/);
  const game = new Game({ seed: 5 });
  game.randomizePlayerFleet();
  game.startBattle();
  const data = JSON.parse(JSON.stringify(game));
  data.history.push(['fire', 0, 0], ['fire', 0, 0]);
  assert.throws(() => Game.fromJSON(data), /could not be replayed/);
  assert.throws(() => Game.fromJSON({ ...data, history: [['teleport']] }), /could not be replayed/);
  assert.throws(() => Game.fromJSON({ ...data, difficulty: 'godlike', history: [] }), /Unknown difficulty/);
});

test('unseeded games refuse to save', () => {
  assert.throws(() => JSON.stringify(new Game()), /seeded/);
});
