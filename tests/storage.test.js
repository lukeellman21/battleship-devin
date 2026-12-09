import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, KEYS, DEFAULT_SETTINGS } from '../src/ui/storage.js';
import { Game, BATTLE, OVER, COMPUTER } from '../src/game/game.js';
import { EMPTY_STATS, recordGame } from '../src/game/stats.js';

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

const brokenStorage = {
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('QuotaExceededError'); },
  removeItem() { throw new Error('SecurityError'); },
};

test('a game in progress survives a reload through storage', () => {
  const storage = memoryStorage();
  const store = createStore(storage);
  const game = new Game({ seed: 1234, difficulty: 'hard', rules: 'salvo' });
  game.randomizePlayerFleet();
  game.startBattle();
  game.playerFire(0, 0);
  store.saveGame(game);

  const restored = createStore(storage).loadGame();
  assert.equal(restored.phase, BATTLE);
  assert.equal(restored.difficulty, 'hard');
  assert.equal(restored.rules, 'salvo');
  assert.deepEqual(restored.log, game.log);
  assert.deepEqual(restored.playerBoard.ships, game.playerBoard.ships);
});

test('finished, corrupt or unreplayable saves are discarded, not resumed', () => {
  const storage = memoryStorage();
  const store = createStore(storage);
  assert.equal(store.loadGame(), null);

  storage.setItem(KEYS.game, '{not json');
  assert.equal(store.loadGame(), null);

  storage.setItem(KEYS.game, JSON.stringify({ version: 1, seed: 1, history: [['fire', 0, 0]] }));
  assert.equal(store.loadGame(), null);
  assert.equal(storage.getItem(KEYS.game), null, 'the bad save is removed');

  const game = new Game({ seed: 2 });
  game.randomizePlayerFleet();
  game.startBattle();
  while (game.phase !== OVER) {
    if (game.turn === COMPUTER) game.computerFire();
    else for (let k = 0; k < 100 && !game.playerFire(Math.floor(k / 10), k % 10); k++);
  }
  store.saveGame(game);
  assert.equal(store.loadGame(), null, 'a finished game starts fresh');
});

test('stats and settings round-trip and fall back to defaults when invalid', () => {
  const storage = memoryStorage();
  const store = createStore(storage);
  assert.deepEqual(store.loadStats(), EMPTY_STATS);
  assert.deepEqual(store.loadSettings(), DEFAULT_SETTINGS);

  const stats = { ...EMPTY_STATS, played: 1, wins: 1, streak: 1, bestStreak: 1, bestAccuracy: 40, fewestShots: 60 };
  store.saveStats(stats);
  store.saveSettings({ difficulty: 'easy', rules: 'salvo', muted: true });
  assert.deepEqual(store.loadStats(), stats);
  assert.deepEqual(store.loadSettings(), { difficulty: 'easy', rules: 'salvo', muted: true });

  storage.setItem(KEYS.settings, JSON.stringify({ difficulty: 'nightmare', rules: 7, muted: 'yes' }));
  assert.deepEqual(store.loadSettings(), DEFAULT_SETTINGS);
});

test('a missing or throwing storage never breaks the game', () => {
  for (const storage of [undefined, null, brokenStorage]) {
    const store = createStore(storage);
    assert.equal(store.loadGame(), null);
    assert.equal(store.saveGame(new Game({ seed: 1 })), false);
    assert.doesNotThrow(() => store.clearGame());
    assert.deepEqual(store.loadStats(), EMPTY_STATS);
    assert.deepEqual(store.loadSettings(), DEFAULT_SETTINGS);
  }
});

test('loading stats picks up games recorded by another tab, and keeps in-memory stats without storage', () => {
  const storage = memoryStorage();
  const tabA = createStore(storage);
  const tabB = createStore(storage);
  const inMemoryB = tabB.loadStats();
  tabA.saveStats(recordGame(tabA.loadStats(), { won: true, shots: 40, hits: 17 }));
  const finishedB = recordGame(tabB.loadStats(inMemoryB), { won: false, shots: 60, hits: 12 });
  assert.equal(finishedB.played, 2);
  assert.equal(finishedB.wins, 1);
  assert.equal(finishedB.losses, 1);

  const offline = createStore(null);
  const kept = recordGame(EMPTY_STATS, { won: true, shots: 50, hits: 17 });
  assert.deepEqual(offline.loadStats(kept), kept);
});

test('the last finished battle is kept for replay; broken replays are dropped', async () => {
  const { Replay } = await import('../src/game/replay.js');
  const storage = memoryStorage();
  const store = createStore(storage);
  assert.equal(store.loadReplay(), null);

  const game = new Game({ seed: 5 });
  game.randomizePlayerFleet();
  game.startBattle();
  game.playerFire(0, 0);
  assert.equal(store.saveReplay(game), true);
  const replay = store.loadReplay();
  assert.ok(replay instanceof Replay);
  assert.equal(replay.length, game.history.length - game.history.indexOf(game.history.find(([t]) => t === 'start')) - 1);

  storage.setItem(KEYS.replay, JSON.stringify({ version: 1, seed: 5, history: [['start']] }));
  assert.equal(store.loadReplay(), null);
  assert.equal(storage.getItem(KEYS.replay), null);
  assert.equal(createStore(brokenStorage).loadReplay(), null);
});
