import { Game, OVER, DIFFICULTIES, RULES, CLASSIC } from '../game/game.js';
import { EMPTY_STATS, normalizeStats } from '../game/stats.js';
import { Replay } from '../game/replay.js';
import { normalizeMedals } from '../game/medals.js';
import { isDailyKey, normalizeDaily } from '../game/daily.js';

export const KEYS = Object.freeze({
  game: 'battleship.game.v1',
  stats: 'battleship.stats.v1',
  settings: 'battleship.settings.v1',
  replay: 'battleship.replay.v1',
  medals: 'battleship.medals.v1',
  daily: 'battleship.daily.v1',
});

export const DEFAULT_SETTINGS = Object.freeze({ difficulty: 'normal', rules: CLASSIC, muted: false });

/**
 * Wrap a Storage (usually localStorage). Every call tolerates a missing,
 * full or throwing store and corrupt data: persistence is a convenience and
 * must never stop the game from running.
 */
export function createStore(storage) {
  const read = (key) => {
    try {
      const raw = storage?.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const write = (key, value) => {
    if (!storage) return false;
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  };
  const remove = (key) => {
    try {
      storage?.removeItem(key);
    } catch {
      // ignore
    }
  };

  return {
    /** The saved game in progress, or null if there is none or it can't be restored. */
    loadGame() {
      const data = read(KEYS.game);
      if (!data) return null;
      try {
        const game = Game.fromJSON(data);
        if (game.phase !== OVER) return game;
      } catch {
        // fall through: discard the unusable save
      }
      remove(KEYS.game);
      return null;
    },
    saveGame: (game) => write(KEYS.game, game),
    clearGame: () => remove(KEYS.game),

    /** The last finished battle, ready to watch, or null. */
    loadReplay() {
      const data = read(KEYS.replay);
      if (!data) return null;
      try {
        return new Replay(data);
      } catch {
        remove(KEYS.replay);
        return null;
      }
    },
    saveReplay: (game) => write(KEYS.replay, game),

    loadStats: (fallback = EMPTY_STATS) => normalizeStats(read(KEYS.stats) ?? fallback),
    saveStats: (stats) => write(KEYS.stats, stats),

    loadSettings() {
      const s = read(KEYS.settings) ?? {};
      return {
        difficulty: DIFFICULTIES.includes(s.difficulty) ? s.difficulty : DEFAULT_SETTINGS.difficulty,
        rules: RULES.includes(s.rules) ? s.rules : DEFAULT_SETTINGS.rules,
        muted: s.muted === true,
      };
    },
    saveSettings: (settings) => write(KEYS.settings, settings),

    /** Stored medals plus any in `fallback` (earned this session but maybe not saved). */
    loadMedals: (fallback = {}) => ({ ...normalizeMedals(fallback), ...normalizeMedals(read(KEYS.medals)) }),
    saveMedals: (medals) => write(KEYS.medals, normalizeMedals(medals)),

    /** Stored daily results plus any in `fallback` (recorded this session but maybe not saved). */
    loadDaily: (fallback = {}) => normalizeDaily({ ...normalizeDaily(fallback), ...normalizeDaily(read(KEYS.daily)) }),
    /**
     * Keep the first finished attempt for each day. Returns that day's
     * recorded result and whether this attempt is the one that counted.
     */
    recordDaily(key, result, fallback = {}) {
      if (!isDailyKey(key)) return null;
      const all = normalizeDaily({ ...normalizeDaily(fallback), ...normalizeDaily(read(KEYS.daily)) });
      if (all[key]) return { result: all[key], first: false };
      const next = normalizeDaily({ ...all, [key]: result });
      if (!next[key]) return null;
      write(KEYS.daily, next);
      return { result: next[key], first: true };
    },
  };
}
