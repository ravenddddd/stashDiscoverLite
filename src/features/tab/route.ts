/**
 * Where the Discover tab lives in Stash's URL space.
 *
 * Stash owns `/performers/:id/:tab?`, and an unknown tab is redirected back to
 * `/performers/:id`, so the tab cannot register a route of its own. The plugin
 * therefore treats the last path segment as its own state: it reads the id out
 * of the address, remembers whether the page was opened on the Discover tab,
 * and rewrites the segment by hand. None of that logic needs the tab DOM, so it
 * lives here and is tested with plain strings.
 */

/** The two address fields these helpers read. `window.location` fits. */
export interface PathSource {
  pathname: string;
  hash?: string;
}

const PERFORMER_PATH = /\/performers?\/(\d+)/;
const STUDIO_PATH = /\/studios?\/(\d+)/;

function matchPath(source: PathSource, pattern: RegExp): string | null {
  const fromPath = source.pathname.match(pattern);
  const fromHash = (source.hash ?? "").match(pattern);
  const id = (fromPath ?? fromHash)?.[1];
  return id ?? null;
}

/** True on `/performer(s)/<id>` and `/studio(s)/<id>`, hash routes included. */
export function isPerformerPath(source: PathSource): boolean {
  return PERFORMER_PATH.test(source.pathname + (source.hash ?? ""));
}

export function performerIdFrom(source: PathSource): string | null {
  return matchPath(source, PERFORMER_PATH);
}

export function isStudioPath(source: PathSource): boolean {
  return STUDIO_PATH.test(source.pathname + (source.hash ?? ""));
}

export function studioIdFrom(source: PathSource): string | null {
  return matchPath(source, STUDIO_PATH);
}

/** `/performers/12` or `/studios/3`; empty until the entity id is known. */
export function discoverPathBase(
  entityType: string | null | undefined,
  entityId: string | null | undefined
): string {
  if (!entityId) return "";
  return `/${entityType === "studio" ? "studios" : "performers"}/${entityId}`;
}

export interface DiscoverPath {
  kind: "performer" | "studio";
  id: string;
}

/** Parses a `/performers/<id>/discover` link (used to intercept clicks). */
export function matchDiscoverPath(pathname: string): DiscoverPath | null {
  const match = /^\/(performers|studios)\/([^/]+)\/discover\/?$/.exec(pathname);
  if (!match?.[1] || !match[2]) return null;
  return {
    kind: match[1] === "studios" ? "studio" : "performer",
    id: match[2],
  };
}

/** The address for `base`, with the Discover segment appended when active. */
export function discoverUrl(base: string, on: boolean): string {
  return on ? `${base}/discover` : base;
}

type HistoryConstructor = { prototype: Pick<History, "replaceState"> };

/**
 * Rewrites the address without notifying anyone.
 *
 * React Router reads through `window.history.pushState/replaceState`, which
 * Stash patches as well; calling the prototype method directly changes the
 * address while the router stays on the current route, so the unknown-tab
 * redirect never fires. Nothing else here is a URL concern: activation already
 * happened by the time this is called, so a failure is swallowed.
 */
export function replacePathSilently(path: string, win?: Window): void {
  const target = win ?? (typeof window === "undefined" ? null : window);
  if (!target || target.location.pathname === path) return;
  try {
    const historyType = (target as unknown as { History?: HistoryConstructor })
      .History;
    const replace = historyType?.prototype.replaceState;
    if (replace) {
      replace.call(target.history, target.history.state, "", path);
    } else {
      target.history.replaceState(target.history.state, "", path);
    }
  } catch {
    // The address is a convenience; the tab is already showing.
  }
}
