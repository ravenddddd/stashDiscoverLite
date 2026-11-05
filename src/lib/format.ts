/**
 * Small pure formatters and normalisers.
 *
 * These are the ones used from more than one feature: the scene card, the table,
 * the find block and the import dialog all format a duration or dedupe a list,
 * and each used to have its own copy on the way here.
 */
import { pad } from "./dates";

/** `H:MM:SS`, or `M:SS` under an hour; an empty string for nothing to show. */
export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return "";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(rest)}`;
  return `${minutes}:${pad(rest)}`;
}

/** A URL's host without a leading `www.`; the input itself when it is not a URL. */
export function urlHost(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./i, "");
  } catch {
    return String(url ?? "");
  }
}

/**
 * Trimmed, case-insensitively deduped, first spelling kept.
 *
 * Order is the source's order: these lists are shown as they arrived, and a
 * re-sort would make the UI jump when a box returns its tags in another order.
 */
export function dedupeStrings(list: unknown[] | null | undefined): string[] {
  const seen: Record<string, true> = {};
  const out: string[] = [];
  for (const value of list ?? []) {
    const text =
      value === undefined || value === null ? "" : String(value).trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    out.push(text);
  }
  return out;
}

/** Exact-string dedupe, order preserved. */
export function dedupeUrls(urls: string[]): string[] {
  const seen: Record<string, true> = {};
  const out: string[] = [];
  for (const url of urls) {
    if (url && !seen[url]) {
      seen[url] = true;
      out.push(url);
    }
  }
  return out;
}

export function emptyVal(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/** A stash-box enum name as the display string Stash uses: `MIDDLE_EASTERN`. */
export function enumToDisplay(value: unknown): string {
  return String(value)
    .toLowerCase()
    .replace(/(^|_)([a-z])/g, (_, prefix: string, letter: string) => {
      return (prefix ? " " : "") + letter.toUpperCase();
    });
}

/** The name used for matching: NFC, lowercase, whitespace removed. */
export function normalizedName(name: unknown): string {
  return String(name ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, "");
}

export function asArr<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}
