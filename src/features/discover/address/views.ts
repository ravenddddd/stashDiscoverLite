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
import { faDownload, faHouse, faPlayCircle, faUser } from "@/native/stash";
import { MODE_VIEWS, modeFromSearch } from "@/features/scenes/modes";

/** The scenes tab's mode table and its URL codec, shared with the sets below. */
export {
  enabledMode,
  MODE_VIEWS,
  modeFromSearch,
  modeParam,
} from "@/features/scenes/modes";

/** One entry of the page's tab row. */
export interface NavView {
  id: string;
  /** A Font Awesome definition, rendered with `Icon`. */
  icon: unknown;
  /** A catalog key, formatted by the chrome at render time. */
  label: string;
}

/** The page's tabs, in order. */
export const VIEWS: NavView[] = [
  { id: "overview", icon: faHouse, label: "sdl.discover.tab.overview" },
  // One tab for the three lists (subscriptions' window, the source's newest
  // and its ranking); the mode tabs inside pick which.
  { id: "scenes", icon: faPlayCircle, label: "sdl.discover.tab.scenes" },
  { id: "performers", icon: faUser, label: "sdl.discover.tab.performers" },
  { id: "downloads", icon: faDownload, label: "sdl.discover.tab.downloads" },
];

/** Views without a tab; reached from cards, notices and the settings view. */
const EXTRA_VIEWS: Record<string, 1> = { settings: 1 };

/**
 * Whether a path is the Discover page or one of its views.
 *
 * The deployment may carry a base path (`/stash/plugins/...`), so this looks
 * for the page's own segment rather than assuming the path starts with it. A
 * sibling whose name merely begins the same way is not the page.
 */
export function isDiscoverPath(pathname: string): boolean {
  const path = String(pathname || "");
  const at = path.indexOf(DISCOVER_PATH);
  if (at < 0) return false;
  const rest = path.slice(at + DISCOVER_PATH.length);
  return rest === "" || rest.startsWith("/");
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

export const PERFORMER_TABS = [
  "recent",
  "scenes",
  "discover",
  "costars",
  "hot",
] as const;
export const STUDIO_TABS = ["recent", "scenes", "discover"] as const;
export const TAG_TABS = ["recent", "scenes", "discover"] as const;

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
    tabs: PERFORMER_TABS,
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

/** The id a split path names for one entity page, or null. */
function entityIdFromParts(parts: string[], kind: EntityKind): string | null {
  if (parts[0] !== ENTITY_ROUTES[kind].segment) return null;
  return decode(parts[1]) || null;
}

/** `/performer/<stash id>` -> the id; null when the path names another page. */
export function entityIdFromPath(
  pathname: string,
  kind: EntityKind
): string | null {
  return entityIdFromParts(pathParts(pathname), kind);
}

/**
 * Whether the path names an entity page without the id it needs.
 *
 * `/performer` (or a malformed id) names no entity: there is nothing to open,
 * so the page shows the overview and rewrites the address to it.
 */
export function entityPathWithoutId(pathname: string): boolean {
  const parts = pathParts(pathname);
  const first = parts[0] ?? "";
  const kind = ENTITY_KINDS.find(
    (entry) => ENTITY_ROUTES[entry].segment === first
  );
  return !!kind && !entityIdFromParts(parts, kind);
}

/** `/performer/<stash id>/<tab>` -> the tab; null when the path names none. */
export function entityTabFromPath(
  pathname: string,
  kind: EntityKind
): string | null {
  const parts = pathParts(pathname);
  if (!entityIdFromParts(parts, kind)) return null;
  const tab = decode(parts[2]);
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
  const parts = pathParts(pathname);
  const candidate = parts[0] ?? "";
  // An entity page needs the id it opens: a path without one names nothing.
  const kind = ENTITY_KINDS.find(
    (entry) => ENTITY_ROUTES[entry].segment === candidate
  );
  if (kind) {
    return entityIdFromParts(parts, kind)
      ? ENTITY_ROUTES[kind].view
      : "overview";
  }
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
    ENTITY_VIEWS.has(view) ||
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
export const SOURCE_VIEWS = new Set([...PAGED_VIEWS, "performers", "search"]);
