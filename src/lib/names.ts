/**
 * Performer-name matching.
 *
 * A stash-box and a Stash library rarely spell the same person the same way:
 * full-width Latin, hyphens, middle dots, and a romanised name in brackets are
 * all common. Two helpers cover what the planner needs — one key that folds
 * width, case and separators, and one that also splits `名前 (Name)`.
 */

/**
 * The name used for matching: NFKC, lower-case, separators removed.
 *
 * This is deliberately stricter than `normalizedName` in `format.ts`: that one
 * only folds whitespace, which leaves `ＡＩＫＡ` and `Aika-Honda` distinct from
 * `Aika Honda`. NFKC turns full-width characters into their ASCII forms, and
 * the separator class covers what Japanese and Chinese titles use between
 * words.
 */
export function normalizeNameKey(value: unknown): string {
  let text = String(value ?? "");
  try {
    text = text.normalize("NFKC");
  } catch {
    // Older engines without String.prototype.normalize: keep the raw text.
  }
  return text.toLowerCase().replace(/[\s·、，,。/\-—_・]+/g, "");
}

/**
 * `三上悠亜 (Yua Mikami)` → the whole string, then each bracket half.
 *
 * The whole string is tried first because a box sometimes has the bracketed
 * form as the performer's actual name in the library. Only a bracket pair that
 * ends the string is split, so a name with a parenthetical in the middle is
 * left alone.
 */
export function nameVariants(name: unknown): string[] {
  const out: string[] = [];
  const text = String(name ?? "").trim();
  if (!text) return out;
  out.push(text);
  const match = /^(.*?)\s*[（(]([^()（）]+)[)）]\s*$/.exec(text);
  if (match) {
    const outer = (match[1] ?? "").trim();
    const inner = (match[2] ?? "").trim();
    if (outer) out.push(outer);
    if (inner) out.push(inner);
  }
  return out;
}

/** Push `item` unless an entry with the same `id` is already in the list. */
export function pushUniqueById<T extends { id?: unknown }>(
  list: T[],
  item: T
): void {
  for (const entry of list) {
    if (entry.id === item.id) return;
  }
  list.push(item);
}
