import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, OVER, COMPUTER, SALVO } from '../src/game/game.js';
import { Replay } from '../src/game/replay.js';

function finishedGame(opts = {}) {
  const game = new Game({ seed: 11, ...opts });
  game.randomizePlayerFleet();
  game.startBattle();
  game.playerScan(5, 5);
  let k = 0;
  while (game.phase !== OVER) {
    if (game.turn === COMPUTER) game.computerFire();
    else while (!game.playerFire(Math.floor(k / 10), k % 10)) k++;
  }
  return JSON.parse(JSON.stringify(game));
}

test('a replay starts at the first shot with both fleets in place', () => {
  const data = finishedGame();
  const replay = new Replay(data);
  assert.equal(replay.position, 0);
  assert.equal(replay.game.log.length, 0);
  assert.equal(replay.game.playerBoard.ships.length, 5);
  assert.equal(replay.length, data.history.length - data.history.findIndex(([t]) => t === 'start') - 1);
});

test('stepping through a replay reproduces the game log and result exactly', () => {
  for (const rules of ['classic', SALVO]) {
    const data = finishedGame({ rules, difficulty: 'hard' });
    const original = Game.fromJSON(data);
    const replay = new Replay(data);
    const entries = [];
    for (let e = replay.step(); e; e = replay.step()) entries.push(e);
    assert.ok(replay.done);
    assert.deepEqual(entries, original.log);
    assert.equal(replay.game.phase, OVER);
    assert.equal(replay.game.winner, original.winner);
    assert.equal(replay.step(), null);
  }
});

test('seeking matches stepping, in both directions, and clamps', () => {
  const data = finishedGame();
  const replay = new Replay(data);
  for (let i = 0; i < 25; i++) replay.step();
  const stepped = JSON.stringify(replay.game.log);
  replay.seek(replay.length);
  replay.seek(25);
  assert.equal(JSON.stringify(replay.game.log), stepped);
  replay.seek(-3);
  assert.equal(replay.position, 0);
  replay.seek(1e6);
  assert.equal(replay.position, replay.length);
  assert.equal(replay.game.phase, OVER);
});

test('saves that never reached battle, or are corrupt, cannot be replayed', () => {
  const placing = new Game({ seed: 3 });
  placing.randomizePlayerFleet();
  assert.throws(() => new Replay(JSON.parse(JSON.stringify(placing))), /never started/);
  assert.throws(() => new Replay({ version: 1, seed: 3, history: [['fire', 0, 0]] }));
  assert.throws(() => new Replay(null));
});
