/**
 * The panel's search: the bar's text, the candidates, the results and paging.
 *
 * The panel owns what a search produces because a dialog rebuild is meant to
 * drop it. The action row's "Search Resources" button only leaves a request in
 * `search/state`, which this hook picks up and turns into a query.
 */
import { pluginErrorCode, pluginErrorMessage } from "@/api/plugin-op";
import { indexerSearch } from "@/api/indexer-search";
import type { IndexerIdentity } from "@/config/indexer-identity";
import { t } from "@/lib/i18n";
import { toast } from "@/ui/toast";
import { React } from "@/ui/react";
import { sceneDialogBody } from "../dialog-state";
import { type SearchAdvanced } from "./advanced/model";
import { type SearchQuery, searchQueries } from "./query";
import {
  type SearchPayload,
  type SearchResults,
  searchGeneration,
  setIndexerHealth,
  setSearchLoading,
  useDialogSearch,
} from "./state";

// Which failures make the whole identity unreachable. A bad saved site or a
// host this provider cannot speak (`unknownSite`, `unsupported`) is a request
// problem the panel exists to fix; only these hide the route to it.
const IDENTITY_FAILURES = new Set([
  "indexer.requestFailed",
  "indexer.disabled",
  "indexer.notConfigured",
]);

/** The search section is the last one, so its status has to be scrolled to. */
function scrollToBottom(): void {
  const body = sceneDialogBody();
  if (!body) return;
  try {
    body.scrollTo({ top: body.scrollHeight, behavior: "smooth" });
  } catch {
    body.scrollTop = body.scrollHeight;
  }
}

/** The bar and its results move to the top of the dialog together. */
function scrollToAnchor(anchor: HTMLElement | null): void {
  const body = sceneDialogBody();
  if (!body || !anchor) return;
  const delta =
    anchor.getBoundingClientRect().top - body.getBoundingClientRect().top;
  const top = body.scrollTop + delta - 8;
  try {
    body.scrollTo({ top, behavior: "smooth" });
  } catch {
    body.scrollTop = top;
  }
}

export function useSearchRun(
  advanced: SearchAdvanced,
  provider: string,
  defaultKind: string,
  identity: IndexerIdentity
) {
  const store = useDialogSearch();
  const [input, setInput] = React.useState("");
  const [candidates, setCandidates] = React.useState<SearchQuery[]>([]);
  const [results, setResults] = React.useState<SearchResults | null>(null);
  const [page, setPage] = React.useState(1);
  const [searching, setSearching] = React.useState(false);
  const runRef = React.useRef(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const barRef = React.useRef<HTMLDivElement | null>(null);

  // Another indexer answers a different search: the rows on screen belong to
  // the old one. The query stays in the bar for a second press.
  const previousProvider = React.useRef(provider);
  React.useEffect(() => {
    if (previousProvider.current === provider) return;
    previousProvider.current = provider;
    runRef.current += 1;
    setResults(null);
    setPage(1);
    setSearching(false);
    setSearchLoading(false);
  }, [provider]);

  const runSearch = (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query) {
      inputRef.current?.focus();
      return;
    }
    const run = ++runRef.current;
    // The answer belongs to the identity (and session) the search ran under:
    // a later scene or a settings change cannot take it over.
    const generation = searchGeneration();
    setInput(query);
    setResults(null);
    setPage(1);
    setSearching(true);
    setSearchLoading(true, generation);
    scrollToBottom();

    indexerSearch<SearchPayload>({
      query,
      categories: advanced.categories,
      indexers: advanced.indexers,
      provider,
    })
      .then((payload) => {
        // A search that answers proves this identity is back, whichever
        // panel asked: record it before the panel-local guard.
        setIndexerHealth({ ...identity, down: false });
        if (run !== runRef.current) return;
        const data = payload ?? {};
        const effective = String(data.query || query);
        const raw = data.results ?? [];
        setResults({
          items: raw,
          count: typeof data.count === "number" ? data.count : 0,
          shown: raw.length,
          truncated: Boolean(data.truncated),
          query: effective,
          // The answer names the manager; a host that predates the echo keeps
          // the provider this search was started with.
          provider: String(data.provider || provider),
        });
      })
      .catch((failure: unknown) => {
        // A connection failure is a fact about this identity, not about the
        // scene: the action row stops offering a search it cannot complete.
        const code = pluginErrorCode(failure);
        if (code && IDENTITY_FAILURES.has(code)) {
          setIndexerHealth({ ...identity, down: true });
        }
        if (run !== runRef.current || generation !== searchGeneration()) return;
        // The toast is the panel's event: a closed panel stays quiet.
        toast(
          t("sdl.general.failed", {
            subject: t("native.actions.search"),
            message: pluginErrorMessage(failure),
          }),
          {
            variant: "danger",
          }
        );
      })
      .then(() => {
        // The store ignores this when the scene or the dialog moved on; it
        // is that session's flag, not this component's.
        setSearchLoading(false, generation);
        if (run !== runRef.current) return;
        setSearching(false);
      });
  };

  // An external request from the action row: pick the query, then run.
  const requestSeq = store.request ? store.request.seq : 0;
  React.useEffect(() => {
    const request = store.request;
    if (!request) return;
    const scene = store.target?.scene ?? null;
    const list = searchQueries(scene);
    setCandidates(list);
    // The source's default kind decides; a scene that does not carry that
    // field simply has nothing to search yet (the bar stays empty).
    const preferred = list.find((item) => item.kind === defaultKind) ?? null;
    // A second press reuses the bar's text (it may have been edited).
    const query = request.query ?? (input.trim() || preferred?.q || "");
    if (!query) {
      setSearchLoading(false);
      inputRef.current?.focus();
      return;
    }
    runSearch(query);
    // `input` is read as of the request, not tracked: rerunning on every
    // keystroke would fire a search per character.
  }, [requestSeq]);

  // The results are taller than the "searching" line: realign after they land
  // (and after every page change, as the old DOM version did).
  React.useEffect(() => {
    if (!results) return;
    scrollToAnchor(barRef.current);
  }, [results, page]);

  return {
    input,
    setInput,
    candidates,
    results,
    page,
    setPage,
    searching,
    inputRef,
    barRef,
    runSearch,
  };
}
