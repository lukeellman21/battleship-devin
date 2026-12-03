/** Seedable PRNG (mulberry32). Returns floats in [0, 1). */
export function createRng(seed = Date.now()) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomInt(rng, max) {
  return Math.floor(rng() * max);
}

export function pick(rng, items) {
  return items[randomInt(rng, items.length)];
}
