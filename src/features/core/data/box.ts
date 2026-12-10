/**
 * The page's item shape and the few box helpers that still describe it.
 *
 * The live fetchers are gone: the Discover page reads the server store now
 * (`data/catalog.ts`, `features/scenes/data.ts`). A `Box` survives because
 * the item carries the source it came from, and `shapeBoxItem` builds that
 * wrapper.
 */
import type { StashBox } from "@/data/source-rows";
import { hostWithPort } from "@/lib/box-url";

/** One configured source, as the page's own source picker describes it. */
export interface Box {
  endpoint: string;
  name?: string;
  host: string;
}

/** The configured sources, in the shape the item wrapper wants. */
export function boxesOf(boxes: readonly StashBox[]): Box[] {
  return boxes
    .filter((box) => box?.endpoint)
    .map((box) => ({
      endpoint: box.endpoint,
      name: box.name,
      host: hostWithPort(box.endpoint),
    }));
}

/** The shape the page's card and its save path both expect. */
export interface BoxItem<T = Record<string, unknown>> {
  endpoint: string;
  boxName?: string;
  box: { name?: string; endpoint: string };
  fromDiscover: true;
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
    // The main bundle's modal and save path read the source's endpoint; the
    // API key stays on the server now, so the item carries no secret.
    // `fromDiscover` marks the item as coming from this page.
    box: { name: box.name, endpoint: box.endpoint },
    fromDiscover: true,
    scene: rawScene,
    images: (rawScene as { images?: unknown[] } | null)?.images ?? [],
  };
}
