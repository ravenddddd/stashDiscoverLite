/**
 * The result index and the pager, both copied from Stash's List/Pagination.
 *
 * The renderer maps our paging state onto the native props: itemsPerPage,
 * currentPage and totalItems. `metadataByline` carries the notes native would
 * show under the index (matched/found, ignored, lazy loading).
 */
import { t } from "@/lib/i18n";
import { Pagination, PaginationIndex } from "@/native/Pagination";
import {
  getTabFooter,
  requestTabFooterPage,
  subscribeTabFooter,
} from "@/features/tab/state/tab-footer";
import { React } from "@/ui/react";

export function TabFooter({ part }: { part: "index" | "pager" }): unknown {
  const state = React.useSyncExternalStore(
    subscribeTabFooter,
    getTabFooter,
    getTabFooter
  );
  if (!state.visible) return null;

  if (part === "index") {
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
      <PaginationIndex
        itemsPerPage={state.perPage}
        currentPage={state.page}
        totalItems={state.total}
        metadataByline={byline.join(" · ")}
      />
    );
  }

  return (
    <div className="sdr-pager">
      <Pagination
        itemsPerPage={state.perPage}
        currentPage={state.page}
        totalItems={state.total}
        onChangePage={requestTabFooterPage}
        pagePopupPlacement="top"
      />
    </div>
  );
}
