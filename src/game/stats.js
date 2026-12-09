// Career statistics, kept as plain data so the UI can store them anywhere.

export const EMPTY_STATS = Object.freeze({
  played: 0,
  wins: 0,
  losses: 0,
  streak: 0,
  bestStreak: 0,
  bestAccuracy: null,
  fewestShots: null,
});

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const optional = (value, max = Infinity) =>
  (Number.isFinite(value) && value >= 0 && value <= max ? value : null);

/** Accept stored data only field by field, so a corrupt save can't break the game. */
export function normalizeStats(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const wins = count(s.wins);
  const losses = count(s.losses);
  return {
    played: wins + losses,
    wins,
    losses,
    streak: Math.min(count(s.streak), wins),
    bestStreak: Math.min(Math.max(count(s.bestStreak), count(s.streak)), wins),
    bestAccuracy: optional(s.bestAccuracy, 100),
    fewestShots: wins ? optional(s.fewestShots, 100) : null,
  };
}

/** Return new stats with one finished game added. */
export function recordGame(stats, { won, shots, hits }) {
  const s = normalizeStats(stats);
  const accuracy = shots > 0 ? Math.round((hits / shots) * 100) : 0;
  const streak = won ? s.streak + 1 : 0;
  return {
    played: s.played + 1,
    wins: s.wins + (won ? 1 : 0),
    losses: s.losses + (won ? 0 : 1),
    streak,
    bestStreak: Math.max(s.bestStreak, streak),
    bestAccuracy: Math.max(s.bestAccuracy ?? 0, accuracy),
    fewestShots: won ? Math.min(s.fewestShots ?? Infinity, shots) : s.fewestShots,
  };
}

export function winRate(stats) {
  return stats.played ? Math.round((stats.wins / stats.played) * 100) : 0;
}
