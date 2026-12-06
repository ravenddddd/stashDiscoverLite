/**
 * A deterministic rank for one key and seed (FNV-1a, seed mixed twice).
 *
 * The same hash orders the random sort in the three places that need it: the
 * search pane's held window, the injected tab's cached rows, and the server's
 * seeded order. One implementation keeps a page's order stable across them.
 */
export function shuffleRank(key: string, seed: number): number {
  const mixed = seed >>> 0;
  let hash = (2166136261 ^ mixed) >>> 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 16777619) >>> 0;
  }
  return Math.imul(hash ^ mixed, 16777619) >>> 0;
}
