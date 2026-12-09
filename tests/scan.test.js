import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, BATTLE, PLACEMENT, PLAYER, COMPUTER, SALVO, scanArea } from '../src/game/game.js';

function battle(opts = {}) {
  const game = new Game({ seed: 7, ...opts });
  game.randomizePlayerFleet();
  game.startBattle();
  return game;
}

function trueCount(game, row, col) {
  return scanArea(row, col).filter(([r, c]) => {
    const cell = game.enemyBoard.cellAt(r, c);
    return cell.ship && !cell.shot;
  }).length;
}

test('scan area is 3x3, clipped at the edges', () => {
  assert.equal(scanArea(5, 5).length, 9);
  assert.equal(scanArea(0, 0).length, 4);
  assert.equal(scanArea(0, 5).length, 6);
  assert.equal(scanArea(9, 9).length, 4);
});

test('a scan reports the unhit ship cells around it and costs the turn', () => {
  const game = battle();
  const [r, c] = game.enemyBoard.ships[0].cells[1];
  const expected = trueCount(game, r, c);
  assert.ok(expected > 0);
  const scan = game.playerScan(r, c);
  assert.deepEqual(scan, { row: r, col: c, count: expected });
  assert.equal(game.turn, COMPUTER, 'classic: the scan uses your one shot');
  assert.equal(game.scansLeft, 0);
  assert.deepEqual(game.scans, [scan]);
  assert.deepEqual(game.log.at(-1), { volley: 1, shooter: PLAYER, row: r, col: c, outcome: 'scan', count: expected });
  assert.equal(game.enemyBoard.hasShot(r, c), false, 'scanning does not fire');
});

test('cells already hit are not counted again', () => {
  const game = battle();
  const ship = game.enemyBoard.ships[0];
  const [r, c] = ship.cells[0];
  game.playerFire(r, c);
  game.computerFire();
  assert.equal(game.playerScan(r, c).count, trueCount(game, r, c));
  assert.ok(trueCount(game, r, c) < scanArea(r, c).filter(([sr, sc]) => game.enemyBoard.cellAt(sr, sc).ship).length);
});

test('only one scan per game, only on your turn, only during battle, only on the board', () => {
  const placing = new Game({ seed: 1 });
  assert.equal(placing.phase, PLACEMENT);
  assert.equal(placing.playerScan(0, 0), null);

  const game = battle();
  assert.equal(game.playerScan(-1, 0), null);
  assert.equal(game.playerScan(0, 10), null);
  assert.ok(game.playerScan(4, 4));
  assert.equal(game.playerScan(5, 5), null, 'not your turn');
  game.computerFire();
  assert.equal(game.turn, PLAYER);
  assert.equal(game.playerScan(5, 5), null, 'already used');
  assert.equal(game.phase, BATTLE);
});

test('in salvo a scan uses one shot of the volley', () => {
  const game = battle({ rules: SALVO });
  assert.equal(game.shotsLeft, 5);
  game.playerScan(4, 4);
  assert.equal(game.turn, PLAYER);
  assert.equal(game.shotsLeft, 4);
});

test('scans are not counted as shots for accuracy', () => {
  const game = battle();
  game.playerScan(4, 4);
  game.computerFire();
  game.playerFire(0, 0);
  assert.equal(game.shotStats(PLAYER).shots, 1);
});

test('scans survive a save and reload', () => {
  const game = battle({ rules: SALVO });
  game.playerScan(2, 3);
  game.playerFire(0, 0);
  const restored = Game.fromJSON(JSON.parse(JSON.stringify(game)));
  assert.deepEqual(restored.scans, game.scans);
  assert.equal(restored.scansLeft, 0);
  assert.equal(restored.shotsLeft, game.shotsLeft);
  assert.deepEqual(restored.log, game.log);
});

test('the computer learns nothing from your scan', () => {
  const a = battle();
  const b = battle();
  a.playerScan(4, 4);
  b.playerFire(9, 9);
  assert.deepEqual(a.computerFire(), b.computerFire());
});
