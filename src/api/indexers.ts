/**
 * The indexer's configured sites, for the search panel's site picker, and its
 * connection check for the settings row.
 *
 * The list belongs to the provider the settings name (Jackett or Prowlarr):
 * their site ids are different namespaces, so the session cache is kept per
 * provider and switching back to one reuses its answer instead of replaying
 * the other's ids.
 */
import { runPluginOp, type ServerText } from "./plugin-op";

export interface IndexerSite {
  id: string;
  name: string;
}

const pending = new Map<string, Promise<IndexerSite[]>>();

/** Drops the session cache. Tests use it to keep cases independent. */
export function resetIndexerSites(): void {
  pending.clear();
}

export function indexerSites(provider: string): Promise<IndexerSite[]> {
  const key = String(provider || "")
    .trim()
    .toLowerCase();
  const cached = pending.get(key);
  if (cached) return cached;
  const request = runPluginOp<{ indexers?: unknown }>({
    mode: "indexers",
    provider,
  })
    .then((result) => {
      const list = Array.isArray(result?.indexers) ? result.indexers : [];
      const indexers = list.filter((item): item is IndexerSite => {
        const candidate = item as Partial<IndexerSite> | null;
        return (
          !!candidate &&
          typeof candidate.id === "string" &&
          typeof candidate.name === "string"
        );
      });
      // An empty answer is not worth keeping: the indexer may have been
      // starting up, and the next panel open should ask again.
      if (!indexers.length) pending.delete(key);
      return indexers;
    })
    .catch(() => {
      pending.delete(key);
      return [];
    });
  pending.set(key, request);
  return request;
}

export interface IndexerCheck {
  /** The auto check has two states: a usable indexer, or a failure. */
  state: "ok" | "fail";
  /** A message object (`{code, params}`) or a third-party body, as-is. */
  detail?: ServerText;
  hint?: ServerText;
  /** The provider's version, when the probe read one. */
  version?: string;
  checked_at?: number;
}

/**
 * One connection check for the settings row. The values are what the row
 * currently holds, so a just-saved URL or key is what gets checked; the type
 * picks the provider's own probe on the backend.
 */
export function indexerCheck(input: {
  type: string;
  url: string;
  key: string;
  timeout?: number;
}): Promise<IndexerCheck> {
  return runPluginOp<IndexerCheck>({
    mode: "test_indexer",
    type: input.type,
    url: input.url,
    key: input.key,
    timeout: input.timeout,
  });
}
