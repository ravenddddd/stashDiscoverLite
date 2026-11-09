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
