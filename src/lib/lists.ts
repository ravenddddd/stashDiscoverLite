/**
 * A copy of a list with one entry moved.
 *
 * The ordered lists the plugin edits by hand — the sources, the scraper
 * chain's rules, the overview's modules — all mean the same operation, so the
 * bounds check lives here once. An out-of-range move, or a move onto itself,
 * returns the copy in its original order.
 */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (
    from < 0 ||
    to < 0 ||
    from >= next.length ||
    to >= next.length ||
    from === to
  ) {
    return next;
  }
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved as T);
  return next;
}

/** The entries as ids: trimmed, de-duplicated, optionally sorted. */
export function uniqueIds(
  ids: readonly unknown[],
  options: { sorted?: boolean } = {}
): string[] {
  const out = [
    ...new Set(ids.map((id) => String(id ?? "").trim()).filter(Boolean)),
  ];
  return options.sorted ? out.sort() : out;
}
