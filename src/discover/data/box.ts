/**
 * The page's item shape and the few box helpers that still describe it.
 *
 * The live fetchers are gone: the Discover page reads the server store now
 * (`data/catalog.ts`, `data/datasets.ts`). A `Box` survives because the item
 * carries the source it came from, and `shapeBoxItem` builds that wrapper.
 */

/** One configured source, as the page's own source picker describes it. */
export interface Box {
  endpoint: string;
  name?: string;
  host: string;
  apiKey?: string;
}

/** The shape the page's card and its save path both expect. */
export interface BoxItem<T = Record<string, unknown>> {
  endpoint: string;
  boxName?: string;
  box: { name?: string; endpoint: string; api_key: string };
  _dp: true;
  scene: T;
  images: unknown[];
  hasLocalPerformer?: boolean;
}

export function shapeBoxItem<T = Record<string, unknown>>(
  box: Box,
  rawScene: T
): BoxItem<T> {
  return {
    endpoint: box.endpoint,
    boxName: box.name,
    // The main bundle's modal and save path need the box (the API key is used
    // for the scene detail and performer age queries); `_dp` marks the item as
    // coming from this page.
    box: { name: box.name, endpoint: box.endpoint, api_key: box.apiKey || "" },
    _dp: true,
    scene: rawScene,
    images: (rawScene as { images?: unknown[] } | null)?.images ?? [],
  };
}
