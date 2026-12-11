/**
 * Formatters shared by more than one surface: the card's duration, the
 * duration filter's unit strings, the input's timestamp spelling, and the
 * modal's URL dedupe. The two TextUtils functions are ports of Stash's own,
 * so the ported widgets read the same spellings they were written against.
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

/** A byte count as a short figure: `4.7 GB`, `480 MB`, `12 KB`, `8 B`. */
export function formatBytes(value: number): string {
  if (value >= 1024 * 1024 * 1024) {
    return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
  }
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${value} B`;
}

/** Exact-string dedupe, order preserved; empty entries dropped. */
export function dedupeUrls(urls: string[]): string[] {
  return [...new Set(urls.filter(Boolean))];
}

const DURATION_UNITS = [
  { secs: 1, short: "s" },
  { secs: 60, short: "m" },
  { secs: 60 * 60, short: "h" },
  { secs: 60 * 60 * 24, short: "D" },
  { secs: 60 * 60 * 24 * 7, short: "W" },
  { secs: 60 * 60 * 24 * 30, short: "M" },
  { secs: 60 * 60 * 24 * 365, short: "Y" },
] as const;

/**
 * `1h 30m`-style units, Stash's `TextUtils.secondsAsTimeString`.
 *
 * The largest non-zero units first, at most `maxUnitCount` of them; invalid
 * input answers `0s`. The duration filter's fields read this, as native's do.
 */
export function secondsAsTimeString(
  secondsInput: number,
  maxUnitCount = 2
): string {
  if (
    Number.isNaN(parseFloat(String(secondsInput))) ||
    !Number.isFinite(secondsInput)
  ) {
    return "0s";
  }
  let remaining = secondsInput;
  const parts: string[] = [];
  for (const unit of [...DURATION_UNITS].reverse()) {
    const count = Math.floor(remaining / unit.secs);
    if (count !== 0) {
      remaining %= unit.secs;
      parts.push(`${count}${unit.short}`);
    }
  }
  return parts.slice(0, maxUnitCount).join(" ");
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
