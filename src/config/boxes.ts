import { callGQL } from "../api/stash";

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

export async function getStashBoxes(): Promise<StashBox[]> {
  if (cached) return cached;

  const data = await callGQL<BoxesResponse>(
    "query { configuration { general { stashBoxes { name endpoint api_key } } } }"
  );
  const boxes = data.configuration?.general?.stashBoxes ?? [];
  cached = boxes.filter((box) => box?.endpoint);
  return cached;
}

/** For tests, and for a reload that should re-read the configuration. */
export function resetStashBoxesCache(): void {
  cached = null;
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
