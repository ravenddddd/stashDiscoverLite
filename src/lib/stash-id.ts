/**
 * The box id an entity has on a given source.
 *
 * A local Stash record carries `stash_ids` — one per linked source — and the
 * plugin's own pages are keyed by the box id, so a link out of a local record
 * has to find the id that belongs to the source the page is showing.
 */
export interface StashIdLike {
  endpoint?: string | null;
  stash_id?: string | null;
}

export function boxIdFor(
  ids: StashIdLike[] | null | undefined,
  endpoint: string
): string {
  const wanted = String(endpoint ?? "")
    .trim()
    .toLowerCase();
  if (!wanted) return "";
  for (const id of ids ?? []) {
    const boxId = String(id?.stash_id ?? "").trim();
    const source = String(id?.endpoint ?? "")
      .trim()
      .toLowerCase();
    if (boxId && source === wanted) return boxId;
  }
  return "";
}
