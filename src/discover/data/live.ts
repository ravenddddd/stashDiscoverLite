/**
 * Refresh what the page is about to show.
 *
 * Looking at the Discover page is the only reason to fetch a ranking: it is
 * one request per source and the feed is a few, so waiting for a schedule
 * would show yesterday's data for no saving. The work still happens on the
 * server (`sync.refresh`), inside the job queue, so this never talks to a
 * source itself and never runs beside the background job.
 *
 * Both calls are cooled down server-side; a fresh dataset means no request.
 */
import { runPluginOp } from "@/api/plugin-op";

interface RefreshResult {
  refreshed?: boolean;
  reason?: string;
}

async function refresh(what: "recent" | "trending", endpoint?: string) {
  return runPluginOp<RefreshResult>({
    mode: "store",
    op: "sync.refresh",
    payload: endpoint ? { what, endpoint } : { what },
  });
}

/**
 * Refresh the feed and the ranking for the page; returns true when either
 * actually fetched something (so the caller knows whether to reload).
 */
export async function refreshStreams(endpoint?: string): Promise<boolean> {
  try {
    const recent = await refresh("recent");
    const trending = await refresh("trending", endpoint);
    return Boolean(recent?.refreshed || trending?.refreshed);
  } catch {
    // A failed refresh is not a failed page: the store still has what it has.
    return false;
  }
}
