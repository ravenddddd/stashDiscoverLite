/**
 * The indexer search behind the dialog's client search.
 *
 * The query goes through the plugin process, so the indexer's key stays on
 * the server; the answer's rows are typed by the panel that asked.
 */
import { runPluginOp } from "./plugin-op";

export interface IndexerSearchInput {
  query: string;
  /** The selected category ids, joined by the caller's panel. */
  categories: string[];
  /** The selected indexer ids, or empty for every configured one. */
  indexers: string[];
  /** The provider the panel is on (its indexer ids are their own namespace). */
  provider: string;
}

export function indexerSearch<T = unknown>(
  input: IndexerSearchInput
): Promise<T> {
  return runPluginOp<T>({
    mode: "search",
    query: input.query,
    cat: input.categories.join(","),
    indexers: input.indexers,
    type: input.provider,
  });
}
