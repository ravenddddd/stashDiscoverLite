import { create } from "zustand";
import { sourceList, type SourceRow } from "@/api/sources";

export type { SourceRow } from "@/api/sources";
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
 * Source reads publish the supported boxes as a shared snapshot, so remounting
 * toolbars paint from the last answer instead of re-reading the host.
 */
export interface StashBox {
  name?: string;
  endpoint: string;
}

interface StashBoxesStore {
  boxes: StashBox[] | null;
  publish: (boxes: StashBox[] | null) => void;
}

/**
 * The last supported boxes this page read, or null before the first answer.
 *
 * A store rather than component state: remounting toolbars read it
 * synchronously, and a source read publishes to every mounted consumer.
 */
export const useStashBoxes = create<StashBoxesStore>((set) => ({
  boxes: null,
  publish: (boxes) => set({ boxes }),
}));

let rows: Promise<SourceRow[]> | null = null;
let stashBoxesRequest: Promise<StashBox[]> | null = null;

function publishStashBoxes(sourceRows: readonly SourceRow[]): void {
  const boxes = sourceRows
    .filter((row) => Boolean(row.endpoint) && row.status === "ok")
    .map((row) => ({ endpoint: row.endpoint, name: row.name }));
  const current = useStashBoxes.getState().boxes;
  if (
    current &&
    current.length === boxes.length &&
    current.every(
      (box, index) =>
        box.endpoint === boxes[index]?.endpoint &&
        box.name === boxes[index]?.name
    )
  ) {
    return;
  }
  // The plugin shows the name the reader gave each box, not a brand table.
  setBoxNames(boxes);
  useStashBoxes.getState().publish(boxes);
}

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
  const lookup = sourceList({
    probe,
    force: options.probeForce === true,
    endpoint,
  });
  const request = lookup.then((sourceRows) => {
    publishStashBoxes(sourceRows);
    return sourceRows;
  });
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
export function getStashBoxes(): Promise<StashBox[]> {
  const boxes = useStashBoxes.getState().boxes;
  if (boxes !== null) return Promise.resolve(boxes);
  if (stashBoxesRequest) return stashBoxesRequest;
  let request: Promise<StashBox[]> | null = null;
  request = getSourceRows({ probe: true }).then(
    () => {
      if (stashBoxesRequest === request) stashBoxesRequest = null;
      return useStashBoxes.getState().boxes ?? [];
    },
    (error) => {
      if (stashBoxesRequest === request) stashBoxesRequest = null;
      throw error;
    }
  );
  stashBoxesRequest = request;
  return request;
}

/** For tests, and for a reload that should re-read the configuration. */
export function resetStashBoxesCache(): void {
  rows = null;
  stashBoxesRequest = null;
  useStashBoxes.getState().publish(null);
  setBoxNames([]);
}
