/**
 * The two formatters used from more than one feature: the scene card and the
 * scene modal both print a duration, and the modal merges its image URLs.
 * Everything else that lived here was reachable only from its own test.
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

/** Exact-string dedupe, order preserved; empty entries dropped. */
export function dedupeUrls(urls: string[]): string[] {
  return [...new Set(urls.filter(Boolean))];
}

/**
 * `MM:SS`, or `H:MM:SS` from an hour up; the duration input's own format.
 *
 * Stash's `TextUtils.secondsToTimestamp`, which the filter widgets were
 * written against: minutes are unpadded below an hour, and the optional
 * milliseconds are dropped when they are zero. `formatDuration` above
 * answers a card's badge and keeps its own leading-zero rules; this one is
 * for a field the reader types back into.
 */
export function secondsToTimestamp(
  secondsInput: number,
  includeMS = false
): string {
  const seconds = Math.max(0, Math.round(secondsInput * 1000) / 1000);
  const fracMs = Math.round((seconds % 1) * 1000);
  let whole = Math.trunc(seconds);
  const s = whole % 60;
  whole = (whole - s) / 60;
  const m = whole % 60;
  const h = (whole - m) / 60;
  let text = String(s).padStart(2, "0");
  if (h === 0) {
    text = `${m}:${text}`;
  } else {
    text = `${h}:${String(m).padStart(2, "0")}:${text}`;
  }
  if (includeMS && fracMs > 0) {
    text += `.${String(fracMs).padStart(3, "0")}`;
  }
  return text;
}

/**
 * The seconds a `H:MM:SS`, `MM:SS` or `SS` field names, or null when it names
 * nothing. Fractions are accepted (`.5` is half a second).
 */
export function timestampToSeconds(
  value: string | null | undefined
): number | null {
  if (!value) return null;
  const splits = value.split(":");
  if (splits.length > 3) return null;

  const last = splits[splits.length - 1] ?? "";
  let secondsPart = last;
  let fraction = 0;
  if (secondsPart.includes(".")) {
    const parts = secondsPart.split(".");
    if (parts.length !== 2) return null;
    secondsPart = parts[0] ?? "";
    const ms = Number.parseInt(parts[1] ?? "", 10);
    if (Number.isNaN(ms)) return null;
    fraction = ms / 1000;
  }

  let total = 0;
  let factor = 1;
  while (splits.length > 0) {
    const part = splits.pop();
    if (part === undefined) return null;
    const parsed = Number.parseInt(part, 10);
    if (Number.isNaN(parsed)) return null;
    total += factor * parsed;
    factor *= 60;
  }
  return total + fraction;
}
