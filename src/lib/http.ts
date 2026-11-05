/**
 * Request plumbing for stash-box calls: timeouts, 429 backoff and the two
 * throttles that sit in front of a source.
 *
 * The two throttles are not the same thing. `createRateLimiter` is the standing
 * limit (three in flight, 300 ms apart). The per-source gate below only adds a
 * delay while a source is serving 429s — untouched sources pay nothing, so the
 * first screen is not slowed down for a problem it does not have.
 */
import type { SdrError } from "./errors";

/** Every box request is aborted after this — a hung one must not spin forever. */
export const BOX_TIMEOUT_MS = 15_000;

/** One retry cycle is at most three requests. */
export const BOX_MAX_RETRIES = 2;
/** Backoff when the source gives no Retry-After: 2 s, then 4 s. */
export const BOX_BACKOFF_BASE = 2_000;
/** A source asking for longer than this is reported instead of waited for. */
export const RETRY_AFTER_CAP = 15_000;
/** The whole call, waits included, gives up here. */
export const BOX_RETRY_BUDGET = 45_000;
/** How long a source stays slow after it has answered 429. */
export const BOX_PENALTY_MS = 5 * 60 * 1000;
/** The gap between requests while a source is in its penalty. */
export const BOX_PENALTY_DELAY = 1_000;

/**
 * `Retry-After` is either a number of seconds or an HTTP date. Anything else is
 * null — the caller then falls back to its own backoff.
 */
export function parseRetryAfter(
  value: string | null | undefined
): number | null {
  if (!value) return null;
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return Number.parseInt(text, 10) * 1000;
  const at = Date.parse(text);
  if (Number.isNaN(at)) return null;
  return Math.max(0, at - Date.now());
}

export function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function boxHostOf(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return String(endpoint ?? "");
  }
}

interface Gate {
  lastAt: number;
  penalizeUntil: number;
}

const gates: Record<string, Gate> = {};

function gateFor(endpoint: string): Gate {
  const existing = gates[endpoint];
  if (existing) return existing;
  const gate: Gate = { lastAt: 0, penalizeUntil: 0 };
  gates[endpoint] = gate;
  return gate;
}

/**
 * The wait before the next request to this source, in milliseconds.
 *
 * The gap hangs off the last *dispatch* time: zero while the source is healthy,
 * 1 s while it is penalised.
 */
export function boxGateTake(endpoint: string): number {
  const gate = gateFor(endpoint);
  const now = Date.now();
  const gap = now < gate.penalizeUntil ? BOX_PENALTY_DELAY : 0;
  const wait = Math.max(0, gate.lastAt + gap - now);
  gate.lastAt = now + wait;
  return wait;
}

/** Marks a source as rate limited for a while. */
export function boxPenalize(endpoint: string): void {
  gateFor(endpoint).penalizeUntil = Date.now() + BOX_PENALTY_MS;
}

/** Clears the per-source gate state. For tests, and for a full reload. */
export function resetBoxGates(): void {
  for (const endpoint of Object.keys(gates)) delete gates[endpoint];
}

export interface RetryContext {
  attempt: number;
  deadline: number;
}

/**
 * How long to wait before retrying, or null to give up now.
 *
 * Only `ratelimit` is retried. A timeout has already spent its budget, and
 * retrying it would push a reverse proxy into its own timeout; a 429 answers
 * immediately, so retrying it costs nothing.
 */
export function retryWaitFor(err: unknown, ctx: RetryContext): number | null {
  const error = err as Partial<SdrError> | null;
  if (error?.sdrKind !== "ratelimit") return null;
  if (ctx.attempt >= BOX_MAX_RETRIES) return null;

  const now = Date.now();
  if (now >= ctx.deadline) return null;

  const retryAfter = error.retryAfterMs;
  // The source wants a longer wait than we are willing to hold the request for.
  if (retryAfter != null && retryAfter > RETRY_AFTER_CAP) return null;

  const wanted =
    retryAfter != null ? retryAfter : BOX_BACKOFF_BASE * 2 ** ctx.attempt;
  const wait = Math.min(wanted, RETRY_AFTER_CAP);
  if (now + wait >= ctx.deadline) return null;
  return wait;
}

export interface RateLimiter {
  submit<T>(task: () => Promise<T>): Promise<T>;
}

/**
 * At most `maxConcurrent` tasks in flight, dispatched no closer than
 * `minIntervalMs` apart.
 */
export function createRateLimiter(
  maxConcurrent: number,
  minIntervalMs: number
): RateLimiter {
  interface Queued {
    run: () => Promise<unknown>;
    resolve: (value: unknown) => void;
    reject: (reason: unknown) => void;
  }

  const queue: Queued[] = [];
  let active = 0;
  let lastDispatch = 0;

  function tryDispatch(): void {
    if (queue.length === 0 || active >= maxConcurrent) return;
    const now = Date.now();
    const wait = Math.max(0, lastDispatch + minIntervalMs - now);
    if (wait > 0) {
      setTimeout(tryDispatch, wait);
      return;
    }

    const task = queue.shift();
    if (!task) return;
    active++;
    lastDispatch = Date.now();
    task
      .run()
      .then((result) => {
        active--;
        task.resolve(result);
        tryDispatch();
      })
      .catch((error) => {
        active--;
        task.reject(error);
        tryDispatch();
      });
  }

  return {
    submit<T>(run: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        queue.push({
          run: run as () => Promise<unknown>,
          resolve: resolve as (value: unknown) => void,
          reject,
        });
        tryDispatch();
      });
    },
  };
}
