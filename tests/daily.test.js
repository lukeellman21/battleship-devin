import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, BATTLE, OVER, PLAYER } from '../src/game/game.js';
import { dailyKey, dailySeed, isDailyKey, normalizeDaily, shareText, DAILY_DIFFICULTY, DAILY_RULES } from '../src/game/daily.js';
import { playGame, winningTargets, losingTargets } from './helpers.js';

const fleet = (game) => game.enemyBoard.ships.map((s) => [s.id, s.cells]);

test('the daily key is the local calendar date', () => {
  assert.equal(dailyKey(new Date(2026, 11, 9, 0, 0, 1)), '2026-12-09');
  assert.equal(dailyKey(new Date(2026, 11, 9, 23, 59, 59)), '2026-12-09');
  assert.equal(dailyKey(new Date(2027, 0, 1)), '2027-01-01');
  assert.ok(isDailyKey('2026-12-09'));
  assert.ok(!isDailyKey('2026-12-9') && !isDailyKey(20261209) && !isDailyKey(null));
});

test('the daily seed is stable for a day and different across days', () => {
  assert.equal(dailySeed('2026-12-09'), dailySeed('2026-12-09'));
  const seeds = new Set();
  for (let d = 0; d < 365; d++) {
    const seed = dailySeed(dailyKey(new Date(2026, 0, 1 + d)));
    assert.ok(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 31);
    seeds.add(seed);
  }
  assert.equal(seeds.size, 365);
  assert.throws(() => dailySeed('tomorrow'));
});

test('everyone gets the same enemy fleet on the same day, and a new one the next day', () => {
  assert.deepEqual(fleet(Game.daily('2026-12-09')), fleet(Game.daily('2026-12-09')));
  assert.notDeepEqual(fleet(Game.daily('2026-12-09')), fleet(Game.daily('2026-12-10')));
});

test('daily difficulty and rules are fixed', () => {
  const game = Game.daily('2026-12-09');
  assert.equal(game.daily, '2026-12-09');
  assert.equal(game.difficulty, DAILY_DIFFICULTY);
  assert.equal(game.rules, DAILY_RULES);
  assert.equal(game.setOptions({ difficulty: 'easy' }), false);
  assert.equal(game.difficulty, DAILY_DIFFICULTY);
  const seed = dailySeed('2026-12-09');
  assert.throws(() => new Game({ seed: seed + 1, daily: '2026-12-09' }));
  assert.throws(() => new Game({ seed, daily: '2026-12-09', difficulty: 'easy' }));
  assert.throws(() => new Game({ seed, daily: '2026-12-09', rules: 'salvo' }));
  assert.throws(() => new Game({ seed, daily: 'today' }));
});

test('a daily game saves and resumes as the same daily game', () => {
  const game = Game.daily('2026-12-09');
  game.randomizePlayerFleet();
  game.startBattle();
  game.playerFire(0, 0);
  const data = JSON.parse(JSON.stringify(game));
  assert.equal(data.daily, '2026-12-09');
  const restored = Game.fromJSON(data);
  assert.equal(restored.daily, '2026-12-09');
  assert.equal(restored.phase, BATTLE);
  assert.deepEqual(restored.log, game.log);
  assert.throws(() => Game.fromJSON({ ...data, seed: data.seed + 1 }));
});

test('ordinary saves have no daily field and resume as ordinary games', () => {
  const game = new Game({ seed: 5 });
  const data = JSON.parse(JSON.stringify(game));
  assert.ok(!('daily' in data));
  assert.equal(Game.fromJSON(data).daily, null);
});

test('the share grid shows only cells the player fired at', () => {
  const game = Game.daily('2026-12-09');
  game.randomizePlayerFleet();
  game.startBattle();
  playGame(game, winningTargets(game));
  assert.equal(game.phase, OVER);
  assert.equal(game.winner, PLAYER);
  const lines = shareText(game, 'https://example.test/').split('\n');
  assert.equal(lines[0], 'Battleship daily 2026-12-09');
  assert.equal(lines[1], 'Victory · 17 shots · 100% accuracy');
  const grid = lines.slice(2, 12);
  assert.equal(grid.length, 10);
  for (const row of grid) assert.equal([...row].length, 10);
  const cells = grid.join('');
  assert.equal([...cells].filter((ch) => ch === '🟥').length, 17);
  assert.equal([...cells].filter((ch) => ch !== '⬛').length, 17);
  assert.equal(lines[12], 'https://example.test/');
});

test('a lost daily shares as a defeat with misses marked', () => {
  const game = Game.daily('2026-12-10');
  game.randomizePlayerFleet();
  game.startBattle();
  playGame(game, losingTargets(game));
  const text = shareText(game);
  const shots = game.shotStats(PLAYER).shots;
  if (game.winner === PLAYER) return; // computer was slower than 83 misses: nothing to check
  assert.match(text, /^Battleship daily 2026-12-10\nDefeat · \d+ shots · 0% accuracy\n/);
  assert.equal([...text].filter((ch) => ch === '🟦').length, shots);
});

test('stored daily results drop invalid entries and keep the latest 60 days', () => {
  assert.deepEqual(normalizeDaily(null), {});
  assert.deepEqual(normalizeDaily('x'), {});
  const raw = {
    '2026-12-09': { won: true, shots: 40, hits: 17 },
    '2026-12-08': { won: 'yes', shots: 40, hits: 17 },
    '2026-12-07': { won: false, shots: 10, hits: 11 },
    bogus: { won: true, shots: 1, hits: 1 },
  };
  assert.deepEqual(normalizeDaily(raw), { '2026-12-09': { won: true, shots: 40, hits: 17 } });
  const many = {};
  for (let d = 0; d < 90; d++) many[dailyKey(new Date(2026, 0, 1 + d))] = { won: true, shots: 20, hits: 17 };
  const kept = Object.keys(normalizeDaily(many));
  assert.equal(kept.length, 60);
  assert.equal(kept.at(-1), dailyKey(new Date(2026, 0, 90)));
});
