/**
 * Where the Discover tab lives in Stash's URL space.
 *
 * Stash owns `/performers/:id/:tab?`; an unknown tab path is redirected back to
 * the default tab, so the plugin marks itself with a query parameter instead:
 * `/performers/12?tab=discover`. The router ignores it, a reload keeps it, and
 * removing it leaves whatever native tab is showing untouched. These helpers
 * are pure address logic.
 */

/** The two address fields these helpers read. `window.location` fits. */
export interface PathSource {
  pathname: string;
  hash?: string;
}

// Anchored: the plugin's own page has a `/performer/<id>` segment too
// (`/plugins/stashDiscoverLite/performer/...`), and an unanchored pattern
// matched a UUID's leading digits and treated that page as a native one.
const PERFORMER_PATH = /^\/performers?\/(\d+)/;
const STUDIO_PATH = /^\/studios?\/(\d+)/;
const TAG_PATH = /^\/tags?\/(\d+)/;

/** A hash route is `#/performers/12`; the leading `#` is not part of the path. */
function hashPath(source: PathSource): string {
  return (source.hash ?? "").replace(/^#/, "");
}

function matchPath(source: PathSource, pattern: RegExp): string | null {
  const fromPath = source.pathname.match(pattern);
  const fromHash = hashPath(source).match(pattern);
  const id = (fromPath ?? fromHash)?.[1];
  return id ?? null;
}

/** True on `/performer(s)/<id>` and `/studio(s)/<id>`, hash routes included. */
export function isPerformerPath(source: PathSource): boolean {
  return (
    PERFORMER_PATH.test(source.pathname) ||
    PERFORMER_PATH.test(hashPath(source))
  );
}

export function performerIdFrom(source: PathSource): string | null {
  return matchPath(source, PERFORMER_PATH);
}

export function isStudioPath(source: PathSource): boolean {
  return (
    STUDIO_PATH.test(source.pathname) || STUDIO_PATH.test(hashPath(source))
  );
}

export function studioIdFrom(source: PathSource): string | null {
  return matchPath(source, STUDIO_PATH);
}

/** True on `/tag(s)/<id>`, hash routes included (v23: tags have a tab too). */
export function isTagPath(source: PathSource): boolean {
  return TAG_PATH.test(source.pathname) || TAG_PATH.test(hashPath(source));
}

export function tagIdFrom(source: PathSource): string | null {
  return matchPath(source, TAG_PATH);
}

/** `/performers/12`, `/studios/3` or `/tags/45`; empty until the id is known. */
export function discoverPathBase(
  entityType: string | null | undefined,
  entityId: string | null | undefined
): string {
  if (!entityId) return "";
  const segment =
    entityType === "studio"
      ? "studios"
      : entityType === "tag"
        ? "tags"
        : "performers";
  return `/${segment}/${entityId}`;
}

/** The address for `base`, marked as the Discover tab when active. */
export function discoverUrl(base: string, on: boolean): string {
  return on ? `${base}?tab=discover` : base;
}

/**
 * The tab's address with its page, in native list form: `?tab=discover&p=5`
 * (`p` is what Stash's own list filters read; page one leaves it out).
 */
export function discoverPageUrl(base: string, page: number): string {
  if (!(page > 1)) return discoverUrl(base, true);
  return `${base}?tab=discover&p=${Math.floor(page)}`;
}

/** `url` with the source parameter set, or removed when the value is null. */
export function withEndpointParam(
  url: string,
  endpoint: string | null
): string {
  const hashAt = url.indexOf("#");
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  const body = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const queryAt = body.indexOf("?");
  const path = queryAt >= 0 ? body.slice(0, queryAt) : body;
  const params = new URLSearchParams(
    queryAt >= 0 ? body.slice(queryAt + 1) : ""
  );
  const value = String(endpoint ?? "").trim();
  if (value) params.set("endpoint", value);
  else params.delete("endpoint");
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}${hash}`;
}

/** The page the address names, or null. Native's `p`, 1-based. */
export function pageFromSearch(search: string): number | null {
  try {
    const value = Number(new URLSearchParams(search).get("p"));
    return Number.isFinite(value) && value > 1 ? Math.floor(value) : null;
  } catch {
    return null;
  }
}

/** True when the address asks for the Discover tab (Stash ignores the param). */
export function discoverTabRequested(search: string): boolean {
  try {
    return new URLSearchParams(search).get("tab") === "discover";
  } catch {
    return false;
  }
}

type HistoryConstructor = { prototype: Pick<History, "replaceState"> };

/**
 * Rewrites the address without notifying anyone.
 *
 * React Router reads through `window.history.pushState/replaceState`, which
 * Stash patches as well; calling the prototype method directly changes the
 * address while the router stays on the current route. A failure is swallowed:
 * the tab is already showing by the time this runs.
 */
export function replaceUrlSilently(url: string, win?: Window): void {
  const target = win ?? (typeof window === "undefined" ? null : window);
  if (!target) return;
  const current = target.location.pathname + target.location.search;
  if (current === url) return;
  try {
    const historyType = (target as unknown as { History?: HistoryConstructor })
      .History;
    const replace = historyType?.prototype.replaceState;
    if (replace) {
      replace.call(target.history, target.history.state, "", url);
    } else {
      target.history.replaceState(target.history.state, "", url);
    }
  } catch {
    // The address is a convenience.
  }
}
