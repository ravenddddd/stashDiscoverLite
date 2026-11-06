/**
 * The scene modal's Jackett search: the bar, the ranked result list and its
 * paging.
 *
 * The panel owns everything a search produces — the results, the page and the
 * error — because a modal rebuild is meant to drop them. The action row's
 * "Search Resources" button only leaves a request in `search-state`, which is
 * also where the "a search is running" flag comes from.
 */
import { pluginErrorMessage, runLocalizedOp } from "@/api/plugin-op";
import { copyText } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { Icon, faMagnifyingGlass } from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { rankSearchResults } from "../search-rank";
import {
  type SearchQuery,
  searchKindLabel,
  searchKindOf,
  searchQueryAlts,
  searchQueryFor,
} from "../search-query";
import {
  type SearchNotice,
  type SearchPayload,
  type SearchResource,
  getModalSearchState,
  pushSearchNotice,
  setSearchLoading,
  subscribeModalSearch,
} from "../search-state";

const PAGE_SIZE = 20;

interface RankedResults {
  primary: SearchResource[];
  low: SearchResource[];
  count: number;
  /** How many rows the backend actually sent (for the truncation hint). */
  shown: number;
  truncated: boolean;
  query: string;
}

export interface SearchPanelHandlers {
  /** The plugin's toast, still owned by `main.ts`. */
  toast(text: string): void;
}

let handlers: SearchPanelHandlers | null = null;

export function setSearchPanelHandlers(next: SearchPanelHandlers): void {
  handlers = next;
}

function modalBody(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".sdr-scene-modal .modal-body");
}

/** The search section is the last one, so its status has to be scrolled to. */
function scrollToBottom(): void {
  const body = modalBody();
  if (!body) return;
  try {
    body.scrollTo({ top: body.scrollHeight, behavior: "smooth" });
  } catch {
    body.scrollTop = body.scrollHeight;
  }
}

/** The results are much taller than the "searching" line; realign to the top. */
function scrollToHeader(anchor: HTMLElement | null): void {
  const body = modalBody();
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

function SearchBar(props: {
  inputRef: { current: HTMLInputElement | null };
  value: string;
  kind: string;
  onChange(next: string): void;
  onSubmit(): void;
}): unknown {
  const label = props.kind ? searchKindLabel(props.kind) : "";
  const chip = label ? t("search.byKind", { kind: label }) : "";
  return (
    <div className="sdr-search-bar" data-sdr-search-bar="">
      <div className="clearable-input-group search-term-input">
        <input
          ref={props.inputRef}
          type="text"
          className="clearable-text-field form-control"
          data-sdr-search-input=""
          value={props.value}
          placeholder={t("search.placeholder")}
          onInput={(event: { target: { value: string } }) =>
            props.onChange(event.target.value)
          }
          onKeyDown={(event: { key: string; preventDefault(): void }) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            props.onSubmit();
          }}
        />
        <span
          className="badge badge-secondary sdr-search-src"
          data-sdr-search-src=""
          data-kind={props.kind}
          title={props.value}
        >
          {chip}
        </span>
      </div>
      <button
        type="button"
        className="btn btn-primary"
        onClick={props.onSubmit}
      >
        <span className="sdr-dp-bico">
          <Icon icon={faMagnifyingGlass} />
        </span>
        <span className="sdr-dp-btxt">{t("search.search")}</span>
      </button>
    </div>
  );
}

function CopyMagnetButton(props: { magnet: string }): unknown {
  const [state, setState] = React.useState<"idle" | "ok">("idle");
  const onClick = () => {
    copyText(props.magnet).then(
      () => {
        setState("ok");
        setTimeout(() => setState("idle"), 2000);
      },
      () => {
        handlers?.toast(t("search.copyFailed"));
      }
    );
  };
  return (
    <button
      type="button"
      className={`btn btn-sm ${state === "ok" ? "btn-success" : "btn-secondary"}`}
      onClick={onClick}
    >
      {state === "ok" ? t("search.copied") : t("search.copyMagnet")}
    </button>
  );
}

function PushButton(props: {
  magnet?: string | null;
  link?: string | null;
}): unknown {
  const [state, setState] = React.useState<"idle" | "pushing" | "ok" | "err">(
    "idle"
  );
  const onClick = () => {
    if (state !== "idle" && state !== "err") return;
    setState("pushing");
    runLocalizedOp({
      mode: "push_download",
      magnet: props.magnet ?? "",
      link: props.link ?? "",
    }).then(
      () => {
        setState("ok");
        setTimeout(() => setState("idle"), 2500);
      },
      (error: unknown) => {
        setState("err");
        pushSearchNotice(
          t("search.pushFailed", { message: pluginErrorMessage(error) }),
          "error"
        );
        setTimeout(() => setState("idle"), 3000);
      }
    );
  };

  const label =
    state === "pushing"
      ? t("search.pushing")
      : state === "ok"
        ? t("search.pushed")
        : state === "err"
          ? t("search.pushFailedLabel")
          : t("search.push");
  const className = [
    "btn btn-sm",
    state === "ok" ? "btn-success" : "btn-primary",
    state === "err" ? "btn-danger" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={className}
      disabled={state === "pushing"}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function ResultItem(props: { res: SearchResource }): unknown {
  const res = props.res;
  const title = res.title || t("search.untitled");
  const source = res.indexer || res.tracker || "";
  const meta: string[] = [];
  if (res.size_human) meta.push(res.size_human);
  if (typeof res.seeders === "number" && res.seeders >= 0) {
    meta.push(t("search.seeders", { count: res.seeders }));
  }
  if (typeof res.leechers === "number" && res.leechers >= 0) {
    meta.push(t("search.leechers", { count: res.leechers }));
  }

  return (
    <div className="sdr-search-item">
      <div className="sdr-search-item-info">
        <div className="sdr-search-item-title" title={res.title || ""}>
          {title}
        </div>
        <div className="sdr-search-item-meta">
          {source ? (
            <span className="sdr-search-item-indexer" title={source}>
              {source}
            </span>
          ) : null}
          {meta.join(" · ")}
        </div>
      </div>
      <div className="sdr-search-item-actions">
        {res.magnet ? <CopyMagnetButton magnet={res.magnet} /> : null}
        {!res.magnet && res.link ? (
          <a
            href={res.link}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-secondary"
          >
            {t("search.openLink")}
          </a>
        ) : null}
        {res.magnet || res.link ? (
          <PushButton magnet={res.magnet} link={res.link} />
        ) : null}
      </div>
    </div>
  );
}

function Notices(props: { notices: SearchNotice[] }): unknown {
  return (
    <>
      {props.notices.map((notice) => (
        <div
          key={String(notice.id)}
          className={`sdr-notice sdr-notice-${notice.type}`}
        >
          {notice.text}
        </div>
      ))}
    </>
  );
}

export function SearchPanel(): unknown {
  const store = React.useSyncExternalStore(
    subscribeModalSearch,
    getModalSearchState,
    getModalSearchState
  );

  const [input, setInput] = React.useState("");
  const [kind, setKind] = React.useState("");
  const [candidates, setCandidates] = React.useState<SearchQuery[]>([]);
  const [results, setResults] = React.useState<RankedResults | null>(null);
  const [page, setPage] = React.useState(1);
  const [error, setError] = React.useState("");
  const [searching, setSearching] = React.useState(false);

  const runRef = React.useRef(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const headerRef = React.useRef<HTMLDivElement | null>(null);

  const runSearch = (rawQuery: string, nextKind: string) => {
    const query = rawQuery.trim();
    if (!query) {
      inputRef.current?.focus();
      return;
    }
    const run = ++runRef.current;
    setInput(query);
    setKind(nextKind);
    setError("");
    setResults(null);
    setPage(1);
    setSearching(true);
    setSearchLoading(true);
    scrollToBottom();

    runLocalizedOp<SearchPayload>({ mode: "search", query })
      .then((payload) => {
        if (run !== runRef.current) return;
        const data = payload ?? {};
        const effective = String(data.query || query);
        const raw = data.results ?? [];
        const ranked = rankSearchResults(raw, effective);
        setResults({
          primary: ranked.primary,
          low: ranked.low,
          count: typeof data.count === "number" ? data.count : 0,
          shown: raw.length,
          truncated: Boolean(data.truncated),
          query: effective,
        });
      })
      .catch((failure: unknown) => {
        if (run !== runRef.current) return;
        setError(t("search.failed", { message: pluginErrorMessage(failure) }));
      })
      .then(() => {
        if (run !== runRef.current) return;
        setSearching(false);
        setSearchLoading(false);
      });
  };

  // An external request from the action row: pick the query, then run.
  const requestSeq = store.request ? store.request.seq : 0;
  React.useEffect(() => {
    const request = store.request;
    if (!request) return;
    const scene = store.target?.scene ?? null;
    const primary = searchQueryFor(scene);
    const list: SearchQuery[] = primary
      ? [primary, ...searchQueryAlts(scene)]
      : [];
    setCandidates(list);
    // A second press reuses the bar's text (it may have been edited).
    const query = request.query ?? (input.trim() || primary?.q || "");
    if (!query) {
      pushSearchNotice(t("search.noQuery"), "error");
      setSearchLoading(false);
      return;
    }
    runSearch(query, searchKindOf(list, query));
    // `input` is read as of the request, not tracked: rerunning on every
    // keystroke would fire a search per character.
  }, [requestSeq]);

  // The results are taller than the "searching" line: realign after they land
  // (and after every page change, as the old DOM version did).
  React.useEffect(() => {
    if (!results) return;
    scrollToHeader(headerRef.current);
  }, [results, page]);

  const showBar = Boolean(store.request);
  const alternatives = results
    ? candidates.filter((candidate) => candidate.q !== results.query)
    : [];

  const totalPages = results
    ? Math.max(1, Math.ceil(results.primary.length / PAGE_SIZE))
    : 1;
  const start = (page - 1) * PAGE_SIZE;
  const pageItems = results
    ? results.primary.slice(start, start + PAGE_SIZE)
    : [];

  return (
    <div className="sdr-search-panel">
      <Notices notices={store.notices} />

      {showBar ? (
        <SearchBar
          inputRef={inputRef}
          value={input}
          kind={kind}
          onChange={setInput}
          onSubmit={() =>
            runSearch(input, searchKindOf(candidates, input.trim()))
          }
        />
      ) : null}

      {searching ? (
        <div className="sdr-search-loading">
          {t("search.loading", { query: input })}
        </div>
      ) : null}

      {error ? <div className="sdr-search-error">{error}</div> : null}

      {results && !searching ? (
        <>
          <div className="sdr-search-header" ref={headerRef}>
            {t("search.results", { count: results.count })}
          </div>

          {results.truncated ? (
            <div className="sdr-search-truncated">
              {t("search.truncated", {
                count: results.count,
                shown: results.shown,
              })}
            </div>
          ) : null}

          {results.primary.length === 0 ? (
            <>
              <div className="sdr-search-empty">{t("search.empty")}</div>
              {alternatives.length ? (
                <div className="sdr-search-alts">
                  {t("search.tryAnother")}
                  {alternatives.map((alt) => (
                    <button
                      key={alt.q}
                      type="button"
                      className="btn btn-sm btn-secondary"
                      title={alt.q}
                      onClick={() => runSearch(alt.q, alt.kind)}
                    >
                      {searchKindLabel(alt.kind) || alt.kind}
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}

          {results.low.length ? (
            <div className="sdr-search-truncated sdr-search-lowmatch">
              {t("search.lowMatch", { count: results.low.length })}
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  setResults({
                    ...results,
                    primary: [...results.primary, ...results.low],
                    low: [],
                  });
                  setPage(1);
                }}
              >
                {t("search.show")}
              </button>
            </div>
          ) : null}

          {pageItems.length ? (
            <div className="sdr-search-list">
              {pageItems.map((res, index) => (
                <ResultItem key={`${start + index}`} res={res} />
              ))}
            </div>
          ) : null}

          {totalPages > 1 ? (
            <div className="sdr-search-pager">
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                {`← ${t("search.prev")}`}
              </button>
              <span className="sdr-count-info">
                {t("search.page", { page, total: totalPages })}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
              >
                {`${t("search.next")} →`}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountSearchPanel(container: Element): void {
  unmountSearchPanel();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(SearchPanel, null));
}

export function unmountSearchPanel(): void {
  root?.unmount();
  root = null;
}
