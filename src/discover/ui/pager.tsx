/**
 * The page pager, on Stash's own `Pagination`.
 *
 * The performer tab's footer renders the same component: « ‹ 1 2 3 › », and
 * once there are four or more pages the "current / total" dropdown. Native
 * list pages also carry the result index above the grid ("1–24 of 45"); the
 * views place `PagerIndex` there.
 */
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { Pagination, PaginationIndex } from "@/native/Pagination";
import { pageActions } from "../context";
import { pageState as state } from "../state";

/**
 * The pager row, in Stash's floating footer: `pagination-footer-container` is
 * sticky at the bottom (the list pages wrap their pager in the same two
 * elements) and the count popover opens upwards. A single page renders
 * nothing, as native does.
 */
export function Pager(props: {
  total: number;
  perPage: number;
  /** Called after the page changes, for views that keep it in the URL. */
  onPage?: (page: number) => void;
}): unknown {
  if (props.total <= props.perPage) return null;
  const change = (page: number) => {
    state.page = page;
    pageActions().render();
    props.onPage?.(page);
  };
  return (
    <div className="pagination-footer-container">
      <div className="pagination-footer">
        <Pagination
          itemsPerPage={props.perPage}
          currentPage={state.page}
          totalItems={props.total}
          onChangePage={change}
          pagePopupPlacement="top"
        />
      </div>
    </div>
  );
}

/** The native result index: "1–24 of 45" plus an optional byline. */
export function PagerIndex(props: {
  total: number;
  perPage: number;
  byline?: unknown;
}): unknown {
  return (
    <PaginationIndex
      itemsPerPage={props.perPage}
      currentPage={state.page}
      totalItems={props.total}
      metadataByline={props.byline}
    />
  );
}
