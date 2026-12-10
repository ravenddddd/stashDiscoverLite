/**
 * Calendar-date helpers.
 *
 * Everything here works in the browser's local time zone, not UTC: a scene
 * released "today" is today where the person using Stash is sitting. The
 * windows are expressed as date strings because that is what the plugin
 * compares against `release_date` from a stash-box.
 */
import { unitWord } from "./i18n";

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

/** A figure with its unit in the page's language: `3d` in English, `3日` in Japanese. */
function compactAge(
  value: number,
  unit: Intl.NumberFormatOptions["unit"]
): string {
  return `${value}${unitWord(value, unit, "narrow")}`;
}

/**
 * A short "how long ago" for a timestamp: `45m`, `12h`, `3d`.
 *
 * Empty when the value is missing or not a date, so callers can draw their own
 * unknown mark instead of `Invalid Date`. The unit word follows the page's
 * language (the number stays next to it), so a badge stays compact.
 */
export function relativeAge(value: string | number | null | undefined): string {
  if (value === undefined || value === null || value === "") return "";
  const time = typeof value === "number" ? value : Date.parse(String(value));
  if (!Number.isFinite(time)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return compactAge(seconds, "second");
  if (seconds < 3600) return compactAge(Math.floor(seconds / 60), "minute");
  if (seconds < 86_400) return compactAge(Math.floor(seconds / 3600), "hour");
  if (seconds < 86_400 * 30) {
    return compactAge(Math.floor(seconds / 86_400), "day");
  }
  if (seconds < 86_400 * 365) {
    return compactAge(Math.floor(seconds / (86_400 * 30)), "month");
  }
  return compactAge(Math.floor(seconds / (86_400 * 365)), "year");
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
