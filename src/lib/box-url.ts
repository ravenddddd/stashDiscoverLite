/**
 * A stash-box's web address, derived from its GraphQL endpoint.
 *
 * A box endpoint is `<origin>/graphql` (sometimes with a sub-path); the web UI
 * lives at the origin. Endpoints that do not parse are trimmed by hand rather
 * than thrown away.
 */

export function boxWebBase(endpoint: string): string {
  try {
    return new URL(endpoint).origin;
  } catch {
    return endpoint.replace(/\/graphql\/?$/, "").replace(/\/+$/, "");
  }
}

/** The host (with its port) an endpoint points at; an endpoint that does not
 * parse comes back as it is, so a caller still has a word for it. */
export function hostWithPort(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return String(endpoint ?? "");
  }
}
