/**
 * What an address names: the view, the entity pages, the scenes modes, and
 * which of them carry a page, a sort or a source.
 *
 * Reading only — nothing here touches `pageState` or the browser location.
 * `read.ts` turns these into one address record and `build.ts` writes a record
 * back out, so the two directions share these tables instead of each spelling
 * the routes out again.
 */
import { DISCOVER_PATH } from "@/constants";
import { EXTRA_VIEWS, MODE_VIEWS, VIEWS } from "../views/nav";

/** The scenes tab's internal views, re-exported so the sets below share them. */
export { MODE_VIEWS };

/** The scenes tab's URL modes, and the internal views they name. */
const MODE_NAMES: Record<string, string> = {
  subscribed: "subscribed",
  newest: "newest",
  trending: "trending",
  cached: "cached",
  search: "search",
};

/** `?mode=subscribed|newest|trending` -> the internal view; default subscribed. */
export function modeFromSearch(search: string): string {
  const match = /[?&]mode=([a-z]+)/i.exec(search || "");
  const mode = match ? String(match[1]).toLowerCase() : "";
  return MODE_NAMES[mode] || "subscribed";
}

/** The internal view as the address names it. */
export function modeParam(view: string): string {
  if (view === "trending" || view === "cached" || view === "search") {
    return view;
  }
  return view === "newest" ? "newest" : "subscribed";
}

/** The path's segments after the page's own route. */
function pathParts(pathname: string): string[] {
  const path = String(pathname || "");
  const at = path.indexOf(DISCOVER_PATH);
  const rest = at >= 0 ? path.slice(at + DISCOVER_PATH.length) : "";
  return rest.replace(/^\/+/, "").split("/");
}

/** One decoded segment; a malformed escape names nothing rather than throwing. */
function decode(part: string | undefined): string {
  if (!part) return "";
  try {
    return decodeURIComponent(part);
  } catch {
    return "";
  }
}

export type EntityKind = "performer" | "studio" | "tag";

export const PERF_TABS = ["recent", "scenes", "costars"] as const;
export const STUDIO_TABS = ["recent", "scenes"] as const;
export const TAG_TABS = ["recent", "scenes"] as const;

/** One entity page's place in the address and in `pageState`. */
export interface EntityRoute {
  /** The path segment that names the page. */
  segment: string;
  /** The internal view. */
  view: string;
  tabs: readonly string[];
  id: "performerId" | "studioId" | "tagId";
  tab: "performerTab" | "studioTab" | "tagTab";
  endpoint: "performerEndpoint" | "studioEndpoint" | "tagEndpoint";
}

export const ENTITY_ROUTES: Record<EntityKind, EntityRoute> = {
  performer: {
    segment: "performer",
    view: "performerFilter",
    tabs: PERF_TABS,
    id: "performerId",
    tab: "performerTab",
    endpoint: "performerEndpoint",
  },
  studio: {
    segment: "studio",
    view: "studioFilter",
    tabs: STUDIO_TABS,
    id: "studioId",
    tab: "studioTab",
    endpoint: "studioEndpoint",
  },
  tag: {
    segment: "tag",
    view: "tagFilter",
    tabs: TAG_TABS,
    id: "tagId",
    tab: "tagTab",
    endpoint: "tagEndpoint",
  },
};

export const ENTITY_KINDS = Object.keys(ENTITY_ROUTES) as EntityKind[];

/** `/performer/<stash id>` -> the id; null when the path names another page. */
export function entityIdFromPath(
  pathname: string,
  kind: EntityKind
): string | null {
  const parts = pathParts(pathname);
  if (parts[0] !== ENTITY_ROUTES[kind].segment) return null;
  return decode(parts[1]) || null;
}

/** `/performer/<stash id>/<tab>` -> the tab; null when the path names none. */
export function entityTabFromPath(
  pathname: string,
  kind: EntityKind
): string | null {
  if (!entityIdFromPath(pathname, kind)) return null;
  const tab = decode(pathParts(pathname)[2]);
  return ENTITY_ROUTES[kind].tabs.includes(tab) ? tab : null;
}

export function performerIdFromPath(pathname: string): string | null {
  return entityIdFromPath(pathname, "performer");
}

export function performerTabFromPath(pathname: string): string | null {
  return entityTabFromPath(pathname, "performer");
}

export function studioIdFromPath(pathname: string): string | null {
  return entityIdFromPath(pathname, "studio");
}

export function studioTabFromPath(pathname: string): string | null {
  return entityTabFromPath(pathname, "studio");
}

export function tagIdFromPath(pathname: string): string | null {
  return entityIdFromPath(pathname, "tag");
}

export function tagTabFromPath(pathname: string): string | null {
  return entityTabFromPath(pathname, "tag");
}

/** `?endpoint=...`: the list's source, or the entity page's own. */
export function endpointFromSearch(search: string): string | null {
  const match = /[?&]endpoint=([^&]+)/i.exec(search || "");
  if (!match) return null;
  try {
    return decodeURIComponent(match[1] ?? "");
  } catch {
    return null;
  }
}

/** `/plugins/stashDiscoverLite/scenes` -> a scenes mode; the root -> `overview`. */
export function viewFromPath(pathname: string, search = ""): string {
  const candidate = pathParts(pathname)[0] ?? "";
  if (candidate === "performer") return "performerFilter";
  if (candidate === "studio") return "studioFilter";
  if (candidate === "tag") return "tagFilter";
  if (!candidate) return "overview";
  // The scenes tab names its mode in the query (`?mode=…`); there is no
  // second address for the lists, and an old one is just unknown now.
  if (candidate === "scenes") {
    return modeFromSearch(search);
  }
  return EXTRA_VIEWS[candidate] || VIEWS.some((entry) => entry.id === candidate)
    ? candidate
    : "overview";
}

/** Whether the view has an address of its own. */
export function routableView(view: string): boolean {
  return (
    (MODE_VIEWS as readonly string[]).includes(view) ||
    !!EXTRA_VIEWS[view] ||
    VIEWS.some((entry) => entry.id === view)
  );
}

/** The views that read one window per page; the others page locally. */
export const PAGED_VIEWS = new Set([
  "subscribed",
  "newest",
  "trending",
  "cached",
]);

/** The views that name one entity's page (`/performer/…` and its siblings). */
export const ENTITY_VIEWS = new Set(
  ENTITY_KINDS.map((kind) => ENTITY_ROUTES[kind].view)
);

/**
 * The views whose address carries the list's page (`?p=`).
 *
 * Every list has one, however it pages: the scene-feed views read a window from
 * the store, and the entity pages slice a list they already hold. The number
 * lives in one place so the shell can write it back without erasing it, and
 * so a reload or a link opens the page the reader was on.
 */
export const PAGE_VIEWS = new Set([
  ...PAGED_VIEWS,
  ...ENTITY_VIEWS,
  "performers",
  "search",
]);

/** The views whose address names a sort (every list, not overview/settings). */
export const SORT_VIEWS = new Set([...MODE_VIEWS, ...ENTITY_VIEWS]);

/**
 * The views that carry the page-layer source in the address.
 *
 * The search is a question for one source, so its address names which one —
 * without it a deep link (or a source picked on the page) would fall back to
 * the settings' first source between typing a term and submitting it. Every
 * view whose read is one source names it: the cached list reads the selected
 * source's stored rows too (its toolbar draws the same switch), so dropping
 * the parameter there left the address describing another list.
 */
export const SOURCE_VIEWS = new Set([
  "subscribed",
  "newest",
  "trending",
  "cached",
  "performers",
  "search",
]);
