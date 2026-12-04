import { hostWithPort } from "@/lib/box-url";

/**
 * The display name of a stash-box endpoint.
 *
 * The name Stash's configuration carries is the one to show: `StashBox.name`
 * is non-null there, and a reader who renamed their box sees that name
 * everywhere. `data/source-rows.ts` hands the list over with `setBoxNames` as soon
 * as it loads — the direction keeps this module a leaf, which both the tab and
 * the Discover page can import without dragging the data layer along.
 *
 * Before the configuration is read, and for an endpoint it does not list, the
 * caller's name or the host itself is shown.
 */

/** Host -> the name Stash's configuration gives that box. */
const configured: Record<string, string> = {};

/**
 * Records the configured boxes' names. Called by `data/source-rows.ts` when the
 * list is read, and with an empty list when the cache is reset.
 */
export function setBoxNames(
  boxes: Array<{ endpoint?: string; name?: string }>
): void {
  for (const host of Object.keys(configured)) delete configured[host];
  for (const box of boxes) {
    const host = hostWithPort(String(box?.endpoint ?? ""));
    const name = String(box?.name ?? "").trim();
    if (host && name) configured[host] = name;
  }
}

/** The configured name, else the caller's, else the host. */
export function boxNameForEndpoint(
  endpoint: string,
  fallback?: string
): string {
  const host = hostWithPort(String(endpoint ?? ""));
  const given = String(fallback ?? "").trim();
  return configured[host] || given || host;
}
