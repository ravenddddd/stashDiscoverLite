/**
 * The source request statistics the settings page draws (`stats.box`).
 *
 * The rows are written by the backend's request log (`store/requests.py`);
 * this is a read-only view, so the call is a plain `store` operation and
 * never touches a source.
 */
import { runPluginOp } from "./plugin-op";

export interface RequestWindow {
  requests: number;
  errors: number;
  retries: number;
  ratelimit: number;
  bytes: number;
  returned: number;
  avg_duration_ms: number | null;
}

export interface EndpointWindow {
  requests: number;
  errors: number;
  bytes: number;
  returned: number;
  avg_duration_ms: number | null;
}

/** One table row: a source and its numbers inside the selected range. */
export interface RequestEndpointRow extends EndpointWindow {
  endpoint: string;
}

export interface RequestOpRow {
  op: string;
  requests: number;
  errors: number;
  avg_duration_ms: number | null;
  avg_per_page: number | null;
  avg_returned: number | null;
  returned: number;
  total: number;
}

export interface RequestCallerRow {
  caller: string;
  requests: number;
  errors: number;
  returned: number;
  bytes: number;
}

/** One bar of the strip: a bucket start and the requests inside it. */
export interface RequestBucket {
  at: number;
  requests: number;
}

/** How one range's bars are counted; chosen by the backend from its span. */
export type RequestBucketUnit = "hour" | "day" | "week" | "month";

export interface RequestStats {
  /** The range the answer covers, both ends inclusive milliseconds. */
  from: number;
  to: number;
  bucket: RequestBucketUnit;
  summary: RequestWindow & { busiest: number };
  buckets: RequestBucket[];
  by_endpoint: RequestEndpointRow[];
  by_op: RequestOpRow[];
  by_caller: RequestCallerRow[];
}

/**
 * The log's aggregates for one range, or null when the backend cannot answer.
 *
 * `from`/`to` are milliseconds and inclusive; omitting them asks for the last
 * 24 hours. The settings page calls this again on every preset or custom
 * range, so the answer is one range rather than the two the toggle used to
 * carry.
 */
export function readRequestStats(
  range: { from?: number; to?: number } = {}
): Promise<RequestStats | null> {
  return runPluginOp<RequestStats | null>({
    mode: "store",
    op: "stats.box",
    payload: range,
  })
    .then((value) => value ?? null)
    .catch(() => null);
}

export interface ImageStats {
  /** Files with a usable cached copy. */
  files: number;
  bytes: number;
  avg_bytes: number;
  /** Ledger rows whose last fetch failed (the error backoff applies). */
  failed: number;
  /** Catalog URLs with no cached file — the prefetch backlog. */
  missing: number;
  budget_bytes: number;
  /** Added / refreshed in the last 24 hours. */
  fetched_day: number;
  fetched_bytes_day: number;
  /** Files served (accessed) in the last 24 hours. */
  accessed_day: number;
  oldest_access: number | null;
  newest_fetch: number | null;
  by_status: Array<{ status: string; files: number; bytes: number }>;
}

/** The image cache ledger, read against the caller's own budget. */
export function readImageStats(budgetMb: number): Promise<ImageStats | null> {
  return runPluginOp<ImageStats | null>({
    mode: "store",
    op: "stats.images",
    payload: { budget_mb: budgetMb },
  })
    .then((value) => value ?? null)
    .catch(() => null);
}

/** One media pool (shots or trailers): a ledger read, not a download. */
export interface MediaPoolStats {
  files: number;
  bytes: number;
  avg_bytes: number;
  failed: number;
  budget_bytes: number;
  fetched_day: number;
  fetched_bytes_day: number;
  accessed_day: number;
  oldest_access: number | null;
  newest_fetch: number | null;
}

export interface MediaStats {
  shots: MediaPoolStats;
  trailers: MediaPoolStats;
}

/** Both media pools, each measured against its own budget. */
export function readMediaStats(
  shotsMb: number,
  trailersMb: number
): Promise<MediaStats | null> {
  return runPluginOp<MediaStats | null>({
    mode: "store",
    op: "stats.media",
    payload: {
      shots_budget_mb: shotsMb,
      trailers_budget_mb: trailersMb,
    },
  })
    .then((value) => value ?? null)
    .catch(() => null);
}
