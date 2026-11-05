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

export function TabFooter(): unknown {
  const state = React.useSyncExternalStore(
    subscribeTabFooter,
    getTabFooter,
    getTabFooter
  );
  if (!state.visible) return null;

  let text: string;
  if (state.searching) {
    text = t("tab.footer.search", {
      page: state.page,
      pages: state.pageCount,
      matched: state.total,
      found: state.discovered,
    });
  } else if (state.allLoaded) {
    text =
      t("tab.footer.total", {
        page: state.page,
        pages: state.pageCount,
        total: state.total,
      }) +
      (state.ignoredShown
        ? t("tab.footer.ignored", { count: state.ignoredShown })
        : "");
  } else {
    text = t("tab.footer.partial", {
      page: state.page,
      found: state.total,
    });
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
    <>
      <div className="sdr-count-info sdr-count-line text-muted">{text}</div>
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
    </>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountTabFooter(container: Element): void {
  unmountTabFooter();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(TabFooter, null));
}

export function unmountTabFooter(): void {
  if (!root) return;
  root.unmount();
  root = null;
}
