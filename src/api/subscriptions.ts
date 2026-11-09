/**
 * Subscribed entities per source, as the settings page shows them.
 *
 * The count comes from Stash's custom field, read by the backend — the same
 * rows the sync walks. Counting in the page would mean paging Stash's whole
 * performer, studio and tag lists to produce three numbers per source.
 */
import { runPluginOp } from "./plugin-op";

export interface SourceCounts {
  /** Lowercased, like every endpoint the plugin compares. */
  endpoint: string;
  performers: number;
  studios: number;
  tags: number;
}

/** `endpoint -> counts`; sources with no subscriptions are absent. */
export async function readSubscriptionCounts(): Promise<
  Record<string, SourceCounts>
> {
  const result = await runPluginOp<{ counts?: SourceCounts[] }>({
    mode: "store",
    op: "subscriptions.counts",
  });
  const out: Record<string, SourceCounts> = {};
  for (const row of result?.counts ?? []) {
    const endpoint = String(row?.endpoint ?? "")
      .trim()
      .toLowerCase();
    if (!endpoint) continue;
    out[endpoint] = {
      endpoint,
      performers: Number(row.performers) || 0,
      studios: Number(row.studios) || 0,
      tags: Number(row.tags) || 0,
    };
  }
  return out;
}
