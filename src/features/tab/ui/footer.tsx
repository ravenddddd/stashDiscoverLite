/**
 * The result index and the pager, both copied from Stash's List/Pagination.
 *
 * The renderer maps our paging state onto the native props: itemsPerPage,
 * currentPage and totalItems. `metadataByline` carries the notes native would
 * show under the index (matched/found, ignored, lazy loading).
 */
import { t } from "@/lib/i18n";
import { Pagination, PaginationIndex } from "@/native/Pagination";
import { goToPage } from "../controller";
import { useTabView } from "../state/tab-view";
// biome-ignore lint/correctness/noUnusedImports: JSX uses it (classic transform)
import { React } from "@/ui/react";

export function TabFooter({ part }: { part: "index" | "pager" }): unknown {
  const state = useTabView((view) => view.footer);
  if (!state.visible) return null;
  // Native hides the result index while the list it describes is loading.
  if (part === "index" && state.loading) return null;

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
        onChangePage={goToPage}
        pagePopupPlacement="top"
        jumpLimit={state.knownPages}
      />
    </div>
  );
}
