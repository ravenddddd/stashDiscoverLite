/**
 * Failure classification for stash-box requests.
 *
 * A request can fail in ways that need different words in the UI — a rate
 * limited source will recover, a wrong API key will not — so the failure
 * carries a kind, and the kind picks the label. The kinds are also what the
 * retry loop keys off: only `ratelimit` is retried.
 */
import { t } from "./i18n";

export type BoxErrorKind =
  | "timeout"
  | "network"
  | "auth"
  | "ratelimit"
  | "blocked"
  | "graphql"
  | "parse"
  | "unknown";

export interface SdrError extends Error {
  sdrKind: BoxErrorKind;
  /** Set on `ratelimit`: how long the source asked us to wait. */
  retryAfterMs?: number;
  /** Set when the failure was an HTTP status; 404 means "not here", not "broken". */
  status?: number;
}

const BOX_ERROR_KINDS: readonly BoxErrorKind[] = [
  "timeout",
  "network",
  "auth",
  "ratelimit",
  "blocked",
  "graphql",
  "parse",
  "unknown",
];

export function sdrError(kind: BoxErrorKind, message?: string): SdrError {
  const error = new Error(message ?? "") as SdrError;
  error.sdrKind = kind;
  return error;
}

/**
 * The label for a failure kind. An unrecognised kind reads as "unknown" rather
 * than as a raw key, which is what an older backend could still send.
 */
export function boxErrText(kind: string, locale?: string): string {
  const known = BOX_ERROR_KINDS.includes(kind as BoxErrorKind)
    ? kind
    : "unknown";
  return t(`error.${known}`, undefined, locale);
}
