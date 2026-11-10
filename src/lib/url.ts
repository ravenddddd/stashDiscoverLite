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

/**
 * The page a list address names, or null. One-based, and page 1 is the
 * absence of the parameter — the same `p` the injected tab reads.
 */
export function pageFromSearch(search: string): number | null {
  try {
    const value = Number(new URLSearchParams(search).get("p"));
    return Number.isFinite(value) && value > 1 ? Math.floor(value) : null;
  } catch {
    return null;
  }
}

/** `url` with the list's page set, or with the parameter removed for page 1. */
export function withPageParam(url: string, page: number): string {
  const hashAt = url.indexOf("#");
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  const body = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const queryAt = body.indexOf("?");
  const path = queryAt >= 0 ? body.slice(0, queryAt) : body;
  const params = new URLSearchParams(
    queryAt >= 0 ? body.slice(queryAt + 1) : ""
  );
  const value = Math.floor(Number(page) || 0);
  if (value > 1) params.set("p", String(value));
  else params.delete("p");
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}${hash}`;
}

/** `url` with the source named in its query, or without one for null. */
export function withSourceParam(url: string, endpoint: string | null): string {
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
