/**
 * The scene modal's Jackett search: the bar, the result list and its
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
import { Pagination } from "@/native/Pagination";
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  Icon,
  Spinner,
  faDownload,
  faLink,
  faMagnifyingGlass,
} from "@/native/stash";
import { React } from "@/ui/react";
import {
  type SearchQuery,
  searchKindLabel,
  searchKindOf,
  searchQueries,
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

const PAGE_SIZE = 10;

interface SearchResults {
  items: SearchResource[];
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

/** The bar and its results move to the top of the dialog together. */
function scrollToAnchor(anchor: HTMLElement | null): void {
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
  barRef: { current: HTMLDivElement | null };
  inputRef: { current: HTMLInputElement | null };
  value: string;
  candidates: SearchQuery[];
  onChange(next: string): void;
  onPick(candidate: SearchQuery): void;
  onSubmit(): void;
}): unknown {
  const currentKind = searchKindOf(props.candidates, props.value.trim());
  const label = currentKind
    ? searchKindLabel(currentKind)
    : t("search.kind.custom");
  return (
    <div className="sdr-search-bar" data-sdr-search-bar="" ref={props.barRef}>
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
      </div>
      <Dropdown className="sdr-search-kind">
        <DropdownToggle variant="secondary" data-sdr-search-kind="">
          {label}
        </DropdownToggle>
        <DropdownMenu className="sdr-search-kind-menu">
          {props.candidates.map((candidate) => (
            <DropdownItem
              key={`${candidate.kind}-${candidate.q}`}
              className="sdr-search-kind-item"
              active={candidate.q === props.value.trim()}
              title={candidate.q}
              onClick={() => props.onPick(candidate)}
            >
              <span className="sdr-search-kind-label">
                {searchKindLabel(candidate.kind) || candidate.kind}
              </span>
              <span className="text-muted sdr-search-kind-q">
                {candidate.q}
              </span>
            </DropdownItem>
          ))}
        </DropdownMenu>
      </Dropdown>
      <button
        type="button"
        className="btn btn-primary"
        onClick={props.onSubmit}
      >
        <Icon icon={faMagnifyingGlass} className="mr-2" />
        {t("search.search")}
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
  const label = state === "ok" ? t("search.copied") : t("search.copyMagnet");
  return (
    <button
      type="button"
      className={`btn btn-sm ${state === "ok" ? "btn-success" : "btn-secondary"}`}
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      <Icon icon={faLink} />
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
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      <Icon icon={faDownload} />
    </button>
  );
}

/** One result, as a row of Stash's native striped table list. */
function ResultRow(props: { res: SearchResource }): unknown {
  const res = props.res;
  const title = res.title || t("search.untitled");
  const source = res.indexer || res.tracker || "";
  const seeders =
    typeof res.seeders === "number" && res.seeders >= 0 ? res.seeders : "";
  const leechers =
    typeof res.leechers === "number" && res.leechers >= 0 ? res.leechers : "";
  const volume = res.download_volume;
  const free = volume === 0;
  const discount =
    typeof volume === "number" && volume > 0 && volume < 1
      ? Math.min(99, Math.max(1, Math.round((1 - volume) * 100)))
      : 0;

  return (
    <tr className="sdr-search-item">
      <td className="sdr-search-badge-cell">
        {free ? (
          <span className="badge badge-success sdr-search-badge">-100%</span>
        ) : discount ? (
          <span className="badge badge-warning sdr-search-badge">
            {`-${discount}%`}
          </span>
        ) : null}
      </td>
      <td className="sdr-search-item-title" title={res.title || ""}>
        {title}
      </td>
      <td className="sdr-search-item-indexer" title={source}>
        {source}
      </td>
      <td className="text-end sdr-search-item-size">{res.size_human || ""}</td>
      <td className="text-end sdr-search-item-seeders">{seeders}</td>
      <td className="text-end sdr-search-item-leechers">{leechers}</td>
      <td className="sdr-search-item-actions">
        {res.magnet ? <CopyMagnetButton magnet={res.magnet} /> : null}
        {!res.magnet && res.link ? (
          <a
            href={res.link}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-secondary"
            title={t("search.openLink")}
            aria-label={t("search.openLink")}
          >
            <Icon icon={faLink} />
          </a>
        ) : null}
        {res.magnet || res.link ? (
          <PushButton magnet={res.magnet} link={res.link} />
        ) : null}
      </td>
    </tr>
  );
}

function Notices(props: { notices: SearchNotice[] }): unknown {
  return (
    <>
      {props.notices.map((notice) => (
        <div
          key={String(notice.id)}
          className={`alert ${notice.type === "error" ? "alert-danger" : "alert-info"}`}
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
  const [candidates, setCandidates] = React.useState<SearchQuery[]>([]);
  const [results, setResults] = React.useState<SearchResults | null>(null);
  const [page, setPage] = React.useState(1);
  const [error, setError] = React.useState("");
  const [searching, setSearching] = React.useState(false);

  const runRef = React.useRef(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const barRef = React.useRef<HTMLDivElement | null>(null);

  const runSearch = (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query) {
      inputRef.current?.focus();
      return;
    }
    const run = ++runRef.current;
    setInput(query);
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
        setResults({
          items: raw,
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
    const list = searchQueries(scene);
    setCandidates(list);
    const primary = list[0] ?? null;
    // A second press reuses the bar's text (it may have been edited).
    const query = request.query ?? (input.trim() || primary?.q || "");
    if (!query) {
      pushSearchNotice(t("search.noQuery"), "error");
      setSearchLoading(false);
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

  const showBar = Boolean(store.request);

  const totalPages = results
    ? Math.max(1, Math.ceil(results.items.length / PAGE_SIZE))
    : 1;
  const start = (page - 1) * PAGE_SIZE;
  const pageItems = results
    ? results.items.slice(start, start + PAGE_SIZE)
    : [];

  return (
    <div className="sdr-search-panel">
      <Notices notices={store.notices} />

      {showBar ? (
        <SearchBar
          barRef={barRef}
          inputRef={inputRef}
          value={input}
          candidates={candidates}
          onChange={setInput}
          onPick={(candidate) => runSearch(candidate.q)}
          onSubmit={() => runSearch(input)}
        />
      ) : null}

      {searching ? (
        <div className="sdr-search-loading">
          <Spinner animation="border" role="status">
            <span className="sr-only">
              {t("search.loading", { query: input })}
            </span>
          </Spinner>
        </div>
      ) : null}

      {error ? (
        <div className="alert alert-danger sdr-search-error">{error}</div>
      ) : null}

      {results && !searching ? (
        <>
          <h6 className="sdr-search-header">
            {t("search.results", { count: results.count })}
          </h6>

          {results.truncated ? (
            <div className="sdr-search-truncated text-muted">
              {t("search.truncated", {
                count: results.count,
                shown: results.shown,
              })}
            </div>
          ) : null}

          {pageItems.length ? (
            <div className="sdr-search-list">
              <table className="table table-striped sdr-search-table">
                <thead>
                  <tr>
                    <th className="sdr-search-badge-cell" />
                    <th>{t("search.col.title")}</th>
                    <th>{t("search.col.indexer")}</th>
                    <th className="text-end">{t("search.col.size")}</th>
                    <th className="text-end">{t("search.col.seeders")}</th>
                    <th className="text-end">{t("search.col.leechers")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((res, index) => (
                    <ResultRow key={`${start + index}`} res={res} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {totalPages > 1 ? (
            <div className="sdr-search-pager">
              <Pagination
                itemsPerPage={PAGE_SIZE}
                currentPage={page}
                totalItems={results.items.length}
                onChangePage={setPage}
                pagePopupPlacement="top"
              />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
