/**
 * The stash-box instances Stash is configured with, as the backend answers.
 *
 * The page used to ask Stash's GraphQL for `stashBoxes` itself, which handed
 * it every source's API key and a brand-name guess at what the plugin
 * supports. The backend owns both: it reads the configuration with the
 * plugin's own connection, and its capability probe says whether an endpoint
 * speaks stash-box.
 */
import { storeOp } from "./plugin-op";

/** One row of `sources.list`: the configured box and the plugin's view of it. */
export interface SourceRow {
  endpoint: string;
  name?: string;
  /** Whether the saved `sources` list mentions it. */
  listed: boolean;
  /** Whether the plugin may read it (the saved list's switch). */
  enabled: boolean;
  /** `ok`, `unsupported`, `error`, or `unknown` (never probed). */
  status: string;
  version?: string;
  build_type?: string;
  detail?: string;
  /** Failed probes since the last success. */
  failures?: number;
  /** When the next automatic probe is due, in epoch milliseconds. */
  retry_at?: number;
  /** The requests-per-minute cap from Stash, or its default of 240. */
  stash_rate_limit: number;
}

/**
 * The merged source list.
 *
 * `probe` lets the backend resolve `unknown`/stale verdicts; `force`
 * bypasses the TTL and retry clock (the reader's "re-check now"), so only the
 * settings refresh controls send it.
 */
export function sourceList(
  options: { probe?: boolean; force?: boolean; endpoint?: string } = {}
): Promise<SourceRow[]> {
  const endpoint = String(options.endpoint ?? "").trim();
  return storeOp<{ boxes?: SourceRow[] }>("sources.list", {
    probe: options.probe === true,
    force: options.force === true,
    ...(endpoint ? { endpoint } : {}),
  }).then((result) => (Array.isArray(result?.boxes) ? result.boxes : []));
}
