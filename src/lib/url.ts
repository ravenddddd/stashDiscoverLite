/**
 * Turns a plugin-relative path into an absolute URL.
 *
 * Stash can be served under a sub-path (`/stash/`), and a plugin's files are
 * fetched relative to the document's base, not to the origin. Everything the
 * plugin links to — GraphQL, its own assets, box pages — goes through here so
 * the deployment's prefix is applied in one place.
 */

import { DISCOVER_PATH } from "@/constants";

const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;

export function appUrl(path: string | null | undefined): string {
  const raw = String(path ?? "");
  if (
    ABSOLUTE.test(raw) ||
    raw.indexOf("data:") === 0 ||
    raw.indexOf("blob:") === 0
  ) {
    return raw;
  }

  try {
    // `document.baseURI` already carries the SPA's base path; a trailing slash
    // keeps the relative path from replacing its last segment.
    let base = document.baseURI || `${location.origin}/`;
    if (base.charAt(base.length - 1) !== "/") base += "/";
    return new URL(raw.replace(/^\/+/, ""), base).toString();
  } catch {
    return raw;
  }
}

/** The plugin page's address for one performer, with the source it came from. */
export function discoverPerformerPath(
  stashId: string,
  endpoint?: string | null,
  tab?: string | null
): string {
  const segment = tab ? `/${encodeURIComponent(tab)}` : "";
  const base = `${DISCOVER_PATH}/performer/${encodeURIComponent(stashId)}${segment}`;
  return endpoint ? `${base}?endpoint=${encodeURIComponent(endpoint)}` : base;
}

/** The plugin page's address for one tag, shaped like the performer's. */
export function discoverTagPath(
  stashId: string,
  endpoint?: string | null,
  tab?: string | null
): string {
  const segment = tab ? `/${encodeURIComponent(tab)}` : "";
  const base = `${DISCOVER_PATH}/tag/${encodeURIComponent(stashId)}${segment}`;
  return endpoint ? `${base}?endpoint=${encodeURIComponent(endpoint)}` : base;
}

/** The plugin page's address for one studio, shaped like the performer's. */
export function discoverStudioPath(
  stashId: string,
  endpoint?: string | null,
  tab?: string | null
): string {
  const segment = tab ? `/${encodeURIComponent(tab)}` : "";
  const base = `${DISCOVER_PATH}/studio/${encodeURIComponent(stashId)}${segment}`;
  return endpoint ? `${base}?endpoint=${encodeURIComponent(endpoint)}` : base;
}
