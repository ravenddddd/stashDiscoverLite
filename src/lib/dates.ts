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
 * `recentDays` is a plugin setting, so it arrives as a string from Stash in
 * practice — callers coerce it first. Zero, a negative number and a missing
 * value all mean "unlimited", which is upstream's behaviour and is what an
 * unset setting does.
 */
export function recentCutoffDate(
  recentDays: number | null | undefined
): string | null {
  if (!recentDays || recentDays <= 0) return null;
  return localDateStr(new Date(Date.now() - recentDays * 86_400_000));
}
