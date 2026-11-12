/**
 * The indexer's configured sites, for the search panel's site picker, and its
 * connection check for the settings row.
 *
 * The provider is whatever the settings name (Jackett or Prowlarr); both
 * answer the same list shape through the backend, so the panel does not have
 * to know which one it is. The list is cached for the session: a search index
 * rarely changes while the page is open.
 */
import { runPluginOp, type ServerText } from "./plugin-op";

export interface IndexerSite {
  id: string;
  name: string;
}

let pending: Promise<IndexerSite[]> | null = null;

/** Drops the session cache. Tests use it to keep cases independent. */
export function resetIndexerSites(): void {
  pending = null;
}

export function indexerSites(): Promise<IndexerSite[]> {
  if (pending) return pending;
  pending = runPluginOp<{ indexers?: unknown }>({ mode: "indexers" })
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
      if (!indexers.length) pending = null;
      return indexers;
    })
    .catch(() => {
      pending = null;
      return [];
    });
  return pending;
}

export interface IndexerCheck {
  /** The auto check has two states: a usable indexer, or a failure. */
  state: "ok" | "fail";
  /** A message object (`{code, params}`) or a third-party body, as-is. */
  detail?: ServerText;
  hint?: ServerText;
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
