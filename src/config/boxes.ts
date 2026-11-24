import { callGQL } from "@/api/stash";
import { setBoxNames } from "@/lib/box-name";

/**
 * The stash-box instances Stash is configured with.
 *
 * Read once per page: the list only changes when the user edits Stash's
 * settings, which needs a reload anyway. Entries without an endpoint are
 * dropped — they cannot be queried.
 */
export interface StashBox {
  name?: string;
  endpoint: string;
  api_key?: string;
  /** The discover page builds its own objects with this spelling. */
  apiKey?: string;
  [key: string]: unknown;
}

interface BoxesResponse {
  configuration?: {
    general?: {
      stashBoxes?: StashBox[];
    };
  };
}

let cached: StashBox[] | null = null;

/**
 * A source this fork does not speak to.
 *
 * TPDB's list endpoint answers 200 with `scenes: null`, and this fork dropped
 * the REST adapter that worked around it. Such a box is ignored rather than
 * shown and left permanently empty, which would read as a broken plugin.
 *
 * The page drops it by name so it never reaches the source list; the backend
 * reaches the same verdict with a capability probe
 * (`backend/services/capabilities.py`) instead of trusting this regex, so a
 * background task cannot depend on what this file happens to list.
 */
const UNSUPPORTED_BOX = /theporndb\.net/i;

export async function getStashBoxes(): Promise<StashBox[]> {
  if (cached) return cached;

  const data = await callGQL<BoxesResponse>(
    "query { configuration { general { stashBoxes { name endpoint api_key } } } }"
  );
  const boxes = data.configuration?.general?.stashBoxes ?? [];
  const unsupported = boxes.filter(
    (box) => box?.endpoint && UNSUPPORTED_BOX.test(box.endpoint)
  );
  if (unsupported.length > 0) {
    console.warn(
      `[sdl] ignoring ${unsupported.length} ThePornDB source(s): this plugin only supports stash-box`
    );
  }

  cached = boxes.filter(
    (box) => box?.endpoint && !UNSUPPORTED_BOX.test(box.endpoint)
  );
  // The plugin shows the name the reader gave each box, not a brand table.
  setBoxNames(cached);
  return cached;
}

/** For tests, and for a reload that should re-read the configuration. */
export function resetStashBoxesCache(): void {
  cached = null;
  setBoxNames([]);
}

/**
 * A box's API key under either spelling.
 *
 * `configuration.general.stashBoxes` exposes `api_key`; the discover page
 * builds its own source objects with camelCase `apiKey`. Both reach here.
 */
export function boxKey(box: StashBox | null | undefined): string {
  if (!box) return "";
  return box.api_key != null ? box.api_key : (box.apiKey ?? "");
}

/** A configured stash-box, as the page store and the settings page see it. */
export interface BoxLike {
  name?: string;
  endpoint: string;
  api_key?: string;
}
