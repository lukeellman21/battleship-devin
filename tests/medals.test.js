import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, PLAYER, COMPUTER } from '../src/game/game.js';
import { MEDALS, awardMedals, longestHitRun, normalizeMedals } from '../src/game/medals.js';
import { EMPTY_STATS, recordGame } from '../src/game/stats.js';
import { playGame, winningTargets, losingTargets } from './helpers.js';

const ids = (medals) => medals.map((m) => m.id).sort();

function finished(opts, targetsFor, seed = 11) {
  const game = opts.daily ? Game.daily(opts.daily) : new Game({ seed, ...opts });
  game.randomizePlayerFleet();
  game.startBattle();
  return playGame(game, targetsFor(game));
}

function statsAfter(game, before = EMPTY_STATS) {
  const { shots, hits } = game.shotStats(PLAYER);
  return recordGame(before, { won: game.winner === PLAYER, shots, hits });
}

test('every medal has a unique id, a name and a description', () => {
  assert.equal(new Set(MEDALS.map((m) => m.id)).size, MEDALS.length);
  for (const m of MEDALS) assert.ok(m.name && m.description && typeof m.earned === 'function');
});

test('hit runs count consecutive player hits and ignore scans and enemy shots', () => {
  const p = (outcome) => ({ shooter: PLAYER, outcome });
  const e = { shooter: COMPUTER, outcome: 'miss' };
  assert.equal(longestHitRun([]), 0);
  assert.equal(longestHitRun([p('hit'), e, p('hit'), p('scan'), p('sunk'), p('miss'), p('hit')]), 3);
});

test('no medals for a game that is not over', () => {
  const game = new Game({ seed: 3 });
  game.randomizePlayerFleet();
  game.startBattle();
  game.playerFire(0, 0);
  assert.deepEqual(awardMedals({}, game, EMPTY_STATS).fresh, []);
});

test('a perfect win earns the winning medals once', () => {
  const game = finished({}, winningTargets);
  assert.equal(game.winner, PLAYER);
  const stats = statsAfter(game);
  const { earned, fresh } = awardMedals({}, game, stats);
  const got = ids(fresh);
  for (const id of ['first-win', 'sharpshooter', 'blitz', 'hot-streak']) assert.ok(got.includes(id), id);
  for (const id of ['admiral', 'broadside', 'hat-trick', 'daily-duty', 'sonar-ace']) assert.ok(!got.includes(id), id);
  const lostShip = game.playerBoard.ships.some((s) => s.hits === s.length);
  assert.equal(got.includes('untouchable'), !lostShip);
  assert.deepEqual(awardMedals(earned, game, stats).fresh, []);
});

test('a loss earns no winning medals', () => {
  const game = finished({}, losingTargets);
  assert.equal(game.winner, COMPUTER);
  const got = ids(awardMedals({}, game, statsAfter(game)).fresh);
  for (const id of ['first-win', 'untouchable', 'close-call', 'sharpshooter', 'blitz', 'broadside', 'admiral']) {
    assert.ok(!got.includes(id), id);
  }
});

test('mode, difficulty and streak medals', () => {
  const hard = finished({ difficulty: 'hard', rules: 'salvo' }, winningTargets);
  const got = ids(awardMedals({}, hard, statsAfter(hard)).fresh);
  assert.ok(got.includes('admiral') && got.includes('broadside'));

  const daily = finished({ daily: '2026-12-09' }, winningTargets);
  assert.ok(ids(awardMedals({}, daily, statsAfter(daily)).fresh).includes('daily-duty'));

  const streak = { ...EMPTY_STATS, played: 2, wins: 2, streak: 2, bestStreak: 2 };
  const third = finished({}, winningTargets);
  assert.ok(ids(awardMedals({}, third, statsAfter(third, streak)).fresh).includes('hat-trick'));
});

test('a close call is a win with exactly one of your ship cells left', () => {
  const game = finished({}, winningTargets);
  const close = MEDALS.find((m) => m.id === 'close-call');
  const ctx = { game, won: true };
  const ships = game.playerBoard.ships;
  ships.forEach((s) => { s.hits = s.length; });
  ships[0].hits -= 1;
  assert.equal(close.earned(ctx), true);
  ships[1].hits -= 1;
  assert.equal(close.earned(ctx), false);
});

test('sonar ace needs one scan that finds at least 4 ship cells', () => {
  const ace = MEDALS.find((m) => m.id === 'sonar-ace');
  assert.equal(ace.earned({ game: { scans: [{ count: 3 }] } }), false);
  assert.equal(ace.earned({ game: { scans: [{ count: 4 }] } }), true);
});

test('stored medals keep only known ids set to true', () => {
  assert.deepEqual(normalizeMedals(null), {});
  assert.deepEqual(normalizeMedals([1, 2]), {});
  assert.deepEqual(normalizeMedals({ 'first-win': true, blitz: 'yes', fake: true }), { 'first-win': true });
});
