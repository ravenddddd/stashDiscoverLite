/**
 * The brand name of a stash-box endpoint.
 *
 * A leaf module on purpose: both bundles read it, and it must not drag the
 * tab's data layer along — the Discover page shows the same names on cards.
 */

const BRAND_MAP: Record<string, string> = {
  "javstash.org": "JAVStash",
  "stashdb.org": "StashDB",
  "pmvstash.org": "PMVStash",
};

/** "StashDB" for a known host, else the configured name, else the host. */
export function brandNameForEndpoint(
  endpoint: string,
  fallback?: string
): string {
  let host = "";
  try {
    host = new URL(endpoint).host;
  } catch {
    host = String(endpoint || "");
  }
  return BRAND_MAP[host] ?? fallback ?? host;
}
