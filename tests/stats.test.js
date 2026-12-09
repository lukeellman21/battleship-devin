import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_STATS, normalizeStats, recordGame, winRate } from '../src/game/stats.js';

test('recording games tracks wins, losses, streaks and bests', () => {
  let s = { ...EMPTY_STATS };
  s = recordGame(s, { won: true, shots: 50, hits: 17 });
  s = recordGame(s, { won: true, shots: 40, hits: 17 });
  assert.deepEqual(s, { played: 2, wins: 2, losses: 0, streak: 2, bestStreak: 2, bestAccuracy: 43, fewestShots: 40 });
  s = recordGame(s, { won: false, shots: 30, hits: 15 });
  assert.equal(s.streak, 0);
  assert.equal(s.bestStreak, 2);
  assert.equal(s.losses, 1);
  assert.equal(s.bestAccuracy, 50, 'accuracy counts in losses too');
  assert.equal(s.fewestShots, 40, 'a loss never sets fewest shots');
  assert.equal(winRate(s), 67);
});

test('a loss with no shots fired records 0% accuracy, not NaN', () => {
  const s = recordGame(EMPTY_STATS, { won: false, shots: 0, hits: 0 });
  assert.equal(s.bestAccuracy, 0);
  assert.equal(s.fewestShots, null);
});

test('corrupt or missing stored stats fall back to safe values', () => {
  assert.deepEqual(normalizeStats(null), EMPTY_STATS);
  assert.deepEqual(normalizeStats('nonsense'), EMPTY_STATS);
  const s = normalizeStats({ wins: 3, losses: -2, streak: 9, bestStreak: 'x', bestAccuracy: 400, fewestShots: 12.5 });
  assert.deepEqual(s, { played: 3, wins: 3, losses: 0, streak: 3, bestStreak: 3, bestAccuracy: null, fewestShots: 12.5 });
  assert.equal(winRate(EMPTY_STATS), 0);
});
