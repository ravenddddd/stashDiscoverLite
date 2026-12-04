import { runPluginOp } from "@/api/plugin-op";
import { setBoxNames } from "@/lib/box-name";

/**
 * The stash-box instances Stash is configured with, read through the server.
 *
 * The page used to ask Stash's GraphQL for `stashBoxes` itself, which handed
 * it every source's API key and a brand-name guess at what the plugin
 * supports. The backend owns both: it reads the configuration with the
 * plugin's own connection, and its capability probe says whether an endpoint
 * speaks stash-box. The page only needs names, endpoints and that verdict.
 *
 * One read per page: the list only changes when the reader edits Stash's
 * settings or switches a source, which reloads the page or refetches.
 */
export interface StashBox {
  name?: string;
  endpoint: string;
}

/** A configured stash-box, as the page store and the settings page see it. */
export type BoxLike = StashBox;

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
}

let rows: Promise<SourceRow[]> | null = null;

/**
 * Read the merged source list.
 *
 * `probe` lets the backend resolve `unknown`/stale verdicts. `probeForce` is
 * the reader's own "re-check now": it bypasses the TTL and retry clock, and
 * is only sent by the settings page's refresh controls. `force` only discards
 * this module's cache, so a settings visit can repaint without forcing every
 * source to answer.
 */
export function getSourceRows(
  options: {
    probe?: boolean;
    force?: boolean;
    probeForce?: boolean;
    endpoint?: string;
  } = {}
): Promise<SourceRow[]> {
  const probe = options.probe === true;
  // A cached read may carry unknown verdicts; the settings page's probe asks
  // for a fresh answer instead of reusing it.
  if (!probe && !options.force && rows) return rows;
  const endpoint = String(options.endpoint ?? "").trim();
  const request = runPluginOp<{ boxes?: SourceRow[] }>({
    mode: "store",
    op: "sources.list",
    payload: {
      probe,
      force: options.probeForce === true,
      ...(endpoint ? { endpoint } : {}),
    },
  }).then((result) => (Array.isArray(result?.boxes) ? result.boxes : []));
  rows = request;
  request.catch(() => {
    if (rows === request) rows = null;
  });
  return request;
}

/**
 * Re-check one source, or all of them, now.
 *
 * This is the only path that asks for `probeForce`: it is an explicit reader
 * action, and it survives a long failed-probe backoff. The backend still
 * records the new verdict; a failed forced check does not push the automatic
 * retry further away.
 */
export function refreshSource(endpoint?: string): Promise<SourceRow[]> {
  return getSourceRows({
    probe: true,
    probeForce: true,
    force: true,
    endpoint,
  });
}

/**
 * The sources the read paths may use: configured and currently `ok`.
 *
 * `unknown` is resolved by the normal probe first; `error` is a closed gate,
 * not a permission. The list is still filtered by the reader's own switches
 * where it is used (`savedSources` / `orderedSources`); this only removes
 * what this plugin cannot talk to right now.
 */
export async function getStashBoxes(): Promise<StashBox[]> {
  const boxes = (await getSourceRows({ probe: true }))
    .filter((row) => Boolean(row.endpoint) && row.status === "ok")
    .map((row) => ({ endpoint: row.endpoint, name: row.name }));
  // The plugin shows the name the reader gave each box, not a brand table.
  setBoxNames(boxes);
  return boxes;
}

/** For tests, and for a reload that should re-read the configuration. */
export function resetStashBoxesCache(): void {
  rows = null;
  setBoxNames([]);
}
