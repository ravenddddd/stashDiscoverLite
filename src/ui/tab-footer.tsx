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

  const startPage = Math.max(1, state.page - 2);
  const endPage = Math.min(state.knownPages, startPage + 4);
  const firstPage =
    endPage - startPage < 4 ? Math.max(1, endPage - 4) : startPage;
  const pages: number[] = [];
  for (let page = firstPage; page <= endPage; page++) pages.push(page);

  const canNext = state.searching
    ? state.page < state.knownPages
    : state.allLoaded
      ? state.page < state.knownPages
      : true;

  return (
    <div className="sdr-pager">
      <div role="group" className="pagination btn-group">
        <button
          type="button"
          className="btn btn-secondary"
          title={t("tab.footer.previous")}
          disabled={state.page <= 1 || state.loadingPage}
          onClick={() => requestTabFooterPage(state.page - 1)}
        >
          &lt;
        </button>
        {pages.map((page) => (
          <button
            key={page}
            type="button"
            className={
              "page-count btn btn-secondary" +
              (page === state.page ? " active" : "")
            }
            onClick={() => requestTabFooterPage(page)}
          >
            {String(page)}
          </button>
        ))}
        <button
          type="button"
          className="btn btn-secondary"
          title={t("tab.footer.next")}
          disabled={!canNext || state.loadingPage}
          onClick={() => requestTabFooterPage(state.page + 1)}
        >
          &gt;
        </button>
      </div>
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
