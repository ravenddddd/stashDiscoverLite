/**
 * Ranking Jackett results for the scene modal.
 *
 * Jackett's `q` is free text, and indexers OR its words, so searching a whole
 * English title brings back anything sharing one word — which reads as "far
 * too many unrelated results". The score is computed locally as the share of
 * the query's words the title contains, and weak matches fold away instead of
 * disappearing. It is pure string work with no request, so it holds for every
 * indexer.
 */

export interface RankableResult {
  title?: string | null;
}

export interface Ranked<T> {
  /** Matches worth showing first. */
  primary: T[];
  /** Weak matches, folded behind a "show" button. */
  low: T[];
}

const SEARCH_STOPWORDS: Record<string, 1> = {
  the: 1,
  a: 1,
  an: 1,
  and: 1,
  or: 1,
  of: 1,
  in: 1,
  on: 1,
  at: 1,
  to: 1,
  for: 1,
  with: 1,
  by: 1,
  from: 1,
  is: 1,
  it: 1,
  as: 1,
  be: 1,
  vol: 1,
  part: 1,
  full: 1,
};

/**
 * Explicit character ranges instead of `\p{L}`: the latter needs the `u` flag,
 * which older browsers reject at *parse* time — the whole plugin would fail to
 * load.
 */
export function normSearchText(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9À-ɏͰ-ϿЀ-ӿ぀-ヿ㐀-䶿一-鿿가-힯]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function searchQueryTokens(query: unknown): string[] {
  return normSearchText(query)
    .split(" ")
    .filter((word) => word.length >= 2 && !SEARCH_STOPWORDS[word]);
}

/** The whole query present in the title scores 1; otherwise the word share. */
export function titleMatchScore(
  queryNorm: string,
  queryTokens: readonly string[],
  title: unknown
): number {
  const text = normSearchText(title);
  if (!text) return 0;
  if (queryNorm && text.includes(queryNorm)) return 1;
  if (!queryTokens.length) return 0;
  let hit = 0;
  for (const token of queryTokens) {
    if (text.includes(token)) hit++;
  }
  return hit / queryTokens.length;
}

/**
 * Score, sort and fold.
 *
 * A date triple (`26 04 11`) is checked separately: token matching ignores
 * order, so `26 04 11 Millie Morgan` and the correct `26 11 04 Millie Morgan`
 * tie. An adjacent triple earns a bonus and a missing one a penalty, which
 * pushes the right-date row ahead.
 */
export function rankSearchResults<T extends RankableResult>(
  list: readonly T[],
  query: string
): Ranked<T> {
  const queryNorm = normSearchText(query);
  const tokens = searchQueryTokens(query);
  const date = /^\d{2} \d{2} \d{2}( |$)/.test(queryNorm)
    ? queryNorm.slice(0, 8)
    : "";

  const scored = (list ?? []).map((result, index) => {
    const base = titleMatchScore(queryNorm, tokens, result?.title);
    let score = base;
    if (date && base > 0) {
      const text = ` ${normSearchText(result?.title)} `;
      score = text.includes(` ${date} `)
        ? Math.min(1, base + 0.34)
        : base * 0.85;
    }
    return { result, index, score };
  });

  // Nothing matched: the word list does not fit (a Chinese sentence title,
  // say). Ranking and folding would be fiction, so return the list as is.
  const anyHit = scored.some((entry) => entry.score > 0);
  if (!anyHit) return { primary: [...(list ?? [])], low: [] };

  // Equal scores keep the backend's order (Array#sort is stable), so a refresh
  // does not shuffle the list.
  scored.sort((a, b) => b.score - a.score || a.index - b.index);

  const fold = scored.length >= 8; // a short list hides nothing: folding reads as "not found"
  const primary: T[] = [];
  const low: T[] = [];
  for (const entry of scored) {
    if (fold && entry.score < 0.5) low.push(entry.result);
    else primary.push(entry.result);
  }

  // Keep at least three (and at least a fifth of the list) up front: folding
  // everything down to one row reads as a broken search. The rows pulled back
  // are the best of the weak matches.
  const minPrimary = Math.max(3, Math.ceil(scored.length * 0.2));
  while (primary.length < minPrimary && low.length) {
    const next = low.shift();
    if (next !== undefined) primary.push(next);
  }
  return { primary, low };
}
