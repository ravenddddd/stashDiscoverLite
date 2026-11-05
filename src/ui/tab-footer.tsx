/**
 * The count line and the pager, React-owned below the DOM grid.
 *
 * The page-number window and the next-arrow rule mirror the old renderer
 * exactly: every page the cache already covers is numbered, and the arrow keeps
 * fetching while a lazy source still has pages.
 */
import { t } from "../lib/i18n";
import {
  getTabFooter,
  requestTabFooterPage,
  subscribeTabFooter,
} from "../state/tab-footer";
import { React, getReactDOMClient, hasReact } from "./react";
import { Icon } from "./icons";

export function TabFooter({ part }: { part: "index" | "pager" }): unknown {
  const state = React.useSyncExternalStore(
    subscribeTabFooter,
    getTabFooter,
    getTabFooter
  );
  if (!state.visible) return null;

  if (part === "index") {
    const first =
      state.total === 0
        ? 0
        : Math.min((state.page - 1) * state.perPage + 1, state.total);
    const last =
      state.total === 0 ? 0 : Math.min(first + state.perPage - 1, state.total);
    const byline: string[] = [];
    if (state.searching) {
      byline.push(
        t("tab.footer.matched", {
          matched: state.total,
          found: state.discovered,
        })
      );
    }
    if (state.ignoredShown) {
      byline.push(t("tab.footer.ignored", { count: state.ignoredShown }));
    }
    if (!state.allLoaded && !state.searching) {
      byline.push(t("tab.footer.more"));
    }
    return (
      <span className="filter-container text-muted paginationIndex center-text">
        {first}-{last} of {state.total}
        {byline.length ? (
          <>
            <br />
            {byline.join(" · ")}
          </>
        ) : null}
      </span>
    );
  }

  const totalPages = Math.max(1, state.knownPages);
  if (totalPages <= 1) return null;

  const lastPage = totalPages;
  const canNext =
    state.searching || state.allLoaded ? state.page < totalPages : true;

  const pageButtons =
    totalPages >= 4 ? (
      <PageCount
        current={state.page}
        total={totalPages}
        onChange={(page) => requestTabFooterPage(page)}
      />
    ) : (
      Array.from({ length: totalPages }, (_, index) => index + 1).map(
        (page) => (
          <button
            key={page}
            type="button"
            className={
              "btn btn-secondary" + (page === state.page ? " active" : "")
            }
            onClick={() => requestTabFooterPage(page)}
          >
            {String(page)}
          </button>
        )
      )
    );

  return (
    <div className="sdr-pager">
      <div role="group" className="pagination btn-group">
        <button
          type="button"
          className="btn btn-secondary"
          title={t("pager.first")}
          disabled={state.page <= 1 || state.loadingPage}
          onClick={() => requestTabFooterPage(1)}
        >
          «
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          title={t("tab.footer.previous")}
          disabled={state.page <= 1 || state.loadingPage}
          onClick={() => requestTabFooterPage(state.page - 1)}
        >
          &lt;
        </button>
        {pageButtons}
        <button
          type="button"
          className="btn btn-secondary"
          title={t("tab.footer.next")}
          disabled={!canNext || state.loadingPage}
          onClick={() => requestTabFooterPage(state.page + 1)}
        >
          &gt;
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          title={t("pager.last")}
          disabled={state.page >= lastPage || state.loadingPage}
          onClick={() => requestTabFooterPage(lastPage)}
        >
          »
        </button>
      </div>
    </div>
  );
}

function PageCount(props: {
  current: number;
  total: number;
  onChange: (page: number) => void;
}): unknown {
  const [mode, setMode] = React.useState<"menu" | "input" | null>(null);
  const [draft, setDraft] = React.useState(String(props.current));

  function jump(): void {
    const page = Number.parseInt(draft, 10);
    if (page >= 1 && page <= props.total) {
      setMode(null);
      props.onChange(page);
    }
  }

  return (
    <div className="page-count-container">
      <div className="btn-group">
        <button
          type="button"
          className="btn btn-secondary page-count"
          onClick={() => {
            setDraft(String(props.current));
            setMode(mode === "input" ? null : "input");
          }}
        >
          {t("pager.currentTotal", {
            current: props.current,
            total: props.total,
          })}
        </button>
        <button
          type="button"
          className="btn btn-secondary page-count-dropdown"
          title={t("pager.selectPage")}
          onClick={() => setMode(mode === "menu" ? null : "menu")}
        >
          <Icon name="faChevronDown" size="xs" />
        </button>
      </div>

      {mode === "menu" ? (
        <div className="dropdown-menu show">
          {Array.from({ length: props.total }, (_, index) => index + 1).map(
            (page) => (
              <button
                key={page}
                type="button"
                className={
                  "dropdown-item" + (page === props.current ? " active" : "")
                }
                onClick={() => {
                  setMode(null);
                  props.onChange(page);
                }}
              >
                {String(page)}
              </button>
            )
          )}
        </div>
      ) : null}

      {mode === "input" ? (
        <div className="popover show sdr-page-jump">
          <div className="popover-body">
            <input
              type="number"
              className="form-control text-input"
              min="1"
              max={String(props.total)}
              value={draft}
              onChange={(event: { currentTarget: { value: string } }) =>
                setDraft(event.currentTarget.value)
              }
              onKeyDown={(event: { key: string; preventDefault(): void }) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  jump();
                }
              }}
            />
            <button type="button" className="btn btn-primary" onClick={jump}>
              <Icon name="faCheck" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let indexRoot: Root | null = null;
let pagerRoot: Root | null = null;

export function mountTabFooter(
  container: Element,
  part: "index" | "pager"
): void {
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  if (part === "index") {
    indexRoot?.unmount();
    indexRoot = client.createRoot(container);
    indexRoot.render(React.createElement(TabFooter, { part }));
  } else {
    pagerRoot?.unmount();
    pagerRoot = client.createRoot(container);
    pagerRoot.render(React.createElement(TabFooter, { part }));
  }
}

export function unmountTabFooter(): void {
  indexRoot?.unmount();
  indexRoot = null;
  pagerRoot?.unmount();
  pagerRoot = null;
}
