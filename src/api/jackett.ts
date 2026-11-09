/**
 * Jackett's configured indexers, for the search panel's site picker.
 *
 * Jackett answers `t=indexers` on its Torznab endpoint with the same API key
 * the search uses, so the request leaves from the Stash host like the search
 * itself. The list is cached for the session: a search index rarely changes
 * while the page is open.
 */
import { runPluginOp, type ServerText } from "./plugin-op";

export interface JackettIndexer {
  id: string;
  name: string;
}

let pending: Promise<JackettIndexer[]> | null = null;

/** Drops the session cache. Tests use it to keep cases independent. */
export function resetJackettIndexers(): void {
  pending = null;
}

export function jackettIndexers(): Promise<JackettIndexer[]> {
  if (pending) return pending;
  pending = runPluginOp<{ indexers?: unknown }>({ mode: "indexers" })
    .then((result) => {
      const list = Array.isArray(result?.indexers) ? result.indexers : [];
      const indexers = list.filter((item): item is JackettIndexer => {
        const candidate = item as Partial<JackettIndexer> | null;
        return (
          !!candidate &&
          typeof candidate.id === "string" &&
          typeof candidate.name === "string"
        );
      });
      // An empty answer is not worth keeping: Jackett may have been starting
      // up, and the next panel open should ask again.
      if (!indexers.length) pending = null;
      return indexers;
    })
    .catch(() => {
      pending = null;
      return [];
    });
  return pending;
}

export interface JackettCheck {
  /** The auto check has two states: a usable Jackett, or a failure. */
  state: "ok" | "fail";
  /** A message object (`{code, params}`) or a third-party body, as-is. */
  detail?: ServerText;
  hint?: ServerText;
  checked_at?: number;
}

/**
 * One connection check for the settings row: a single `t=caps` request from
 * the Stash host (the browser never talks to Jackett). The values are what the
 * row currently holds, so a just-saved URL or key is what gets checked.
 */
export function jackettCheck(input: {
  url: string;
  key: string;
  timeout?: number;
}): Promise<JackettCheck> {
  return runPluginOp<JackettCheck>({
    mode: "test_jackett",
    url: input.url,
    key: input.key,
    timeout: input.timeout,
  });
}
