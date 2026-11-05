/**
 * Turns a plugin-relative path into an absolute URL.
 *
 * Stash can be served under a sub-path (`/stash/`), and a plugin's files are
 * fetched relative to the document's base, not to the origin. Everything the
 * plugin links to — GraphQL, its own assets, box pages — goes through here so
 * the deployment's prefix is applied in one place.
 */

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
