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
 * A short "how long ago" for a timestamp: `45m`, `12h`, `3d`.
 *
 * Empty when the value is missing or not a date, so callers can draw their own
 * unknown mark instead of `Invalid Date`.
 */
export function relativeAge(value: string | number | null | undefined): string {
  if (value === undefined || value === null || value === "") return "";
  const time = typeof value === "number" ? value : Date.parse(String(value));
  if (!Number.isFinite(time)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 86_400 * 30) return `${Math.floor(seconds / 86_400)}d`;
  if (seconds < 86_400 * 365) {
    return `${Math.floor(seconds / (86_400 * 30))}mo`;
  }
  return `${Math.floor(seconds / (86_400 * 365))}y`;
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
