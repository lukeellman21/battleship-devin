// Daily challenge: one seed per calendar day, so every player meets the same
// enemy fleet. This module must not import game.js (game.js imports it).

import { BOARD_SIZE } from './ships.js';

export const DAILY_DIFFICULTY = 'normal';
export const DAILY_RULES = 'classic';
const KEEP_DAYS = 60;

const KEY = /^\d{4}-\d{2}-\d{2}$/;

export function isDailyKey(key) {
  return typeof key === 'string' && KEY.test(key);
}

/** Today's key in the player's local time zone, e.g. '2026-12-09'. */
export function dailyKey(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** FNV-1a hash of the key: a stable 31-bit seed. */
export function dailySeed(key) {
  if (!isDailyKey(key)) throw new Error(`Not a daily key: ${key}`);
  let h = 0x811c9dc5;
  for (const ch of `battleship-daily:${key}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) >>> 1;
}

const count = (v) => Number.isInteger(v) && v >= 0;

/** Stored daily results ({ key: { won, shots, hits } }), keeping only valid entries. */
export function normalizeDaily(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const keys = Object.keys(raw).filter(isDailyKey).sort().slice(-KEEP_DAYS);
  for (const key of keys) {
    const r = raw[key];
    if (r && typeof r.won === 'boolean' && count(r.shots) && count(r.hits) && r.hits <= r.shots) {
      out[key] = { won: r.won, shots: r.shots, hits: r.hits };
    }
  }
  return out;
}

const MARK = { sunk: '🟥', hit: '🟧', miss: '🟦', none: '⬛' };

/**
 * A spoiler-light result to share: one emoji per enemy cell the player fired
 * at (cells never fired at stay dark, so unfound ships aren't revealed).
 */
export function shareText(game, url = '') {
  const shots = game.log.filter((e) => e.shooter === 'player' && e.outcome !== 'scan');
  const hits = shots.filter((e) => e.outcome !== 'miss').length;
  const accuracy = shots.length ? Math.round((hits / shots.length) * 100) : 0;
  const result = game.winner === 'player' ? 'Victory' : 'Defeat';
  const rows = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    let row = '';
    for (let c = 0; c < BOARD_SIZE; c++) {
      const { shot, sunk } = game.enemyBoard.cellAt(r, c);
      row += sunk ? MARK.sunk : shot ? MARK[shot] : MARK.none;
    }
    rows.push(row);
  }
  return [
    `Battleship daily ${game.daily}`,
    `${result} · ${shots.length} shots · ${accuracy}% accuracy`,
    ...rows,
    ...(url ? [url] : []),
  ].join('\n');
}
