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
}

let rows: Promise<SourceRow[]> | null = null;

export function getSourceRows(
  options: { probe?: boolean; force?: boolean } = {}
): Promise<SourceRow[]> {
  const probe = options.probe === true;
  // A cached read may carry unknown verdicts; the settings page's probe asks
  // for a fresh answer instead of reusing it.
  if (!probe && !options.force && rows) return rows;
  const request = runPluginOp<{ boxes?: SourceRow[] }>({
    mode: "store",
    op: "sources.list",
    payload: { probe },
  }).then((result) => (Array.isArray(result?.boxes) ? result.boxes : []));
  rows = request;
  request.catch(() => {
    if (rows === request) rows = null;
  });
  return request;
}

/**
 * The sources the read paths may use: configured and not a non-stash-box.
 *
 * The list is still filtered by the reader's own switches where it is used
 * (`savedSources` / `orderedSources`); this only removes what this plugin can
 * never talk to.
 */
export async function getStashBoxes(): Promise<StashBox[]> {
  const boxes = (await getSourceRows())
    .filter((row) => Boolean(row.endpoint) && row.status !== "unsupported")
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
