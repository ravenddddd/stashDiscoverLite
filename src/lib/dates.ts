/**
 * Calendar-date helpers.
 *
 * Everything here works in the browser's local time zone, not UTC: a scene
 * released "today" is today where the person using Stash is sitting. The
 * windows are expressed as date strings because that is what the plugin
 * compares against `release_date` from a stash-box.
 */

/** `YYYY-MM-DD` for a local date. */
export function localDateStr(date: Date): string {
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  return `${year}-${month}-${day}`;
}

export function pad(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

/**
 * The earliest date that still counts as recent, or null for "no limit".
 *
 * The setting has no unlimited value any more — the feed and Sync always use a
 * finite range — so callers clamp before they get here. The null return stays
 * as a guard for the one case a caller forgot; nothing in the plugin asks for
 * an open-ended window.
 */
export function recentCutoffDate(
  recentDays: number | null | undefined
): string | null {
  if (!recentDays || recentDays <= 0) return null;
  return localDateStr(new Date(Date.now() - recentDays * 86_400_000));
}
