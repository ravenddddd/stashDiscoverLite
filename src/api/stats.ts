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

export interface RequestStats {
  summary: {
    day: RequestWindow;
    week: RequestWindow;
    busiest_minute: number;
    retention_ms: number;
  };
  by_endpoint: Array<{
    endpoint: string;
    day: number;
    week: number;
    errors: number;
    bytes: number;
    returned: number;
    avg_duration_ms: number | null;
  }>;
  by_op: Array<{
    op: string;
    requests: number;
    errors: number;
    avg_duration_ms: number | null;
    avg_per_page: number | null;
    avg_returned: number | null;
    returned: number;
    total: number;
  }>;
  by_caller: Array<{
    caller: string;
    requests: number;
    errors: number;
    returned: number;
    bytes: number;
  }>;
  hourly: Array<{
    hour: number;
    endpoint: string;
    requests: number;
    returned: number;
  }>;
  page_sizes: Array<{ per_page: number; requests: number }>;
  failures: Array<{
    at: number;
    endpoint: string;
    op: string;
    caller: string;
    status: number;
    outcome: string;
    error: string;
  }>;
}

/** The log's aggregates, or null when the backend cannot answer. */
export function readRequestStats(): Promise<RequestStats | null> {
  return runPluginOp<RequestStats | null>({
    mode: "store",
    op: "stats.box",
    payload: {},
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
