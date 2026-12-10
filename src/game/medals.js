// Medals: achievements checked once, when a battle ends.

import { PLAYER, COMPUTER, OVER, SALVO } from './game.js';

/** Longest run of consecutive player hits (scans don't break or extend it). */
export function longestHitRun(log) {
  let best = 0;
  let run = 0;
  for (const e of log) {
    if (e.shooter !== PLAYER || e.outcome === 'scan') continue;
    run = e.outcome === 'miss' ? 0 : run + 1;
    best = Math.max(best, run);
  }
  return best;
}

const cellsAfloat = (board) => board.ships.reduce((n, s) => n + s.length - s.hits, 0);

export const MEDALS = Object.freeze([
  { id: 'first-win', name: 'First blood', description: 'Win a battle.', earned: (c) => c.won },
  { id: 'untouchable', name: 'Untouchable', description: 'Win without losing a ship.',
    earned: (c) => c.won && c.game.playerBoard.ships.every((s) => s.hits < s.length) },
  { id: 'close-call', name: 'Close call', description: 'Win with one ship cell left afloat.',
    earned: (c) => c.won && cellsAfloat(c.game.playerBoard) === 1 },
  { id: 'sharpshooter', name: 'Sharpshooter', description: 'Win with 50% accuracy or better.',
    earned: (c) => c.won && c.accuracy >= 50 },
  { id: 'blitz', name: 'Blitz', description: 'Win in 40 shots or fewer.',
    earned: (c) => c.won && c.shots <= 40 },
  { id: 'hot-streak', name: 'Hot streak', description: 'Hit 5 shots in a row.',
    earned: (c) => longestHitRun(c.game.log) >= 5 },
  { id: 'sonar-ace', name: 'Sonar ace', description: 'Detect 4 or more ship cells with one sonar scan.',
    earned: (c) => c.game.scans.some((s) => s.count >= 4) },
  { id: 'broadside', name: 'Broadside', description: 'Win a Salvo battle.',
    earned: (c) => c.won && c.game.rules === SALVO },
  { id: 'admiral', name: 'Admiral', description: 'Beat the Hard opponent.',
    earned: (c) => c.won && c.game.difficulty === 'hard' },
  { id: 'hat-trick', name: 'Hat trick', description: 'Win 3 battles in a row.',
    earned: (c) => c.stats.streak >= 3 },
  { id: 'daily-duty', name: 'Daily duty', description: 'Win a daily challenge.',
    earned: (c) => c.won && !!c.game.daily },
]);

/** Stored medals as { id: true }, ignoring unknown ids. */
export function normalizeMedals(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const { id } of MEDALS) if (raw[id] === true) out[id] = true;
  return out;
}

/**
 * Check a finished game. `stats` is the service record after this game was
 * added. Returns the updated medal set and the medals earned for the first time.
 */
export function awardMedals(earned, game, stats) {
  const have = normalizeMedals(earned);
  if (game.phase !== OVER) return { earned: have, fresh: [] };
  const { shots, hits } = game.shotStats(PLAYER);
  const context = {
    game,
    stats,
    won: game.winner === PLAYER,
    lost: game.winner === COMPUTER,
    shots,
    accuracy: shots ? Math.round((hits / shots) * 100) : 0,
  };
  const fresh = MEDALS.filter((m) => !have[m.id] && m.earned(context));
  for (const m of fresh) have[m.id] = true;
  return { earned: have, fresh };
}
