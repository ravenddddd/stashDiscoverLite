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
 * `path` with one query parameter set, or removed when `value` is null.
 *
 * Every page-layer filter rides in the address this way, and they all need
 * the same care: the hash stays at the end, the other parameters are left
 * alone, and `null` (or an empty value) means "this page does not name it".
 * `URL` does the parsing and the encoding; the placeholder base only exists
 * because it wants an absolute address and every caller hands it a path.
 */
const RESOLVE_BASE = "http://page";

export function withParam(
  path: string,
  key: string,
  value: string | null
): string {
  const url = new URL(path || "/", RESOLVE_BASE);
  const text = String(value ?? "").trim();
  if (text) url.searchParams.set(key, text);
  else url.searchParams.delete(key);
  return `${url.pathname}${url.search}${url.hash}`;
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
  const value = Math.floor(Number(page) || 0);
  return withParam(url, "p", value > 1 ? String(value) : null);
}

/** `url` with the source named in its query, or without one for null. */
export function withSourceParam(url: string, endpoint: string | null): string {
  return withParam(url, "endpoint", endpoint);
}
