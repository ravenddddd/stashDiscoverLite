/**
 * The card grid and the list shell every scene list on the plugin draws in.
 *
 * The injected tab, the Discover page's scene-feed views and the entity pages'
 * lists used to assemble the same pieces by hand — Stash's `PaginationIndex`
 * above the cards, the sticky footer pager, the panel that replaces the grid
 * while a read runs, the dialog's page turn, and the native card-width pass.
 * This is those pieces once. The callers hand in the cards and the numbers;
 * they still own what differs: which rows a page holds, what a click opens,
 * and how a page is written back to the address.
 */
import type { ListPager } from "./pager";
import { Pagination, PaginationIndex } from "@/native/Pagination";
import { SidebarPane, SidebarPaneContent } from "@/native/Sidebar";
import {
  CardWidthContext,
  SCENE_ZOOM_WIDTHS,
  useCardWidth,
  useContainerDimensions,
} from "@/ui/card-width";
import { React } from "@/ui/react";
import { StatePanel } from "./state";

export function SceneGrid(props: {
  zoom?: number;
  className?: string;
  /** The list's own handle on the grid (the dialog measures its cards). */
  gridRef?: (element: HTMLDivElement | null) => void;
  children?: unknown;
}): unknown {
  // The width every card in this grid shares: native's own formula, measured
  // on the grid itself and recomputed when the grid or the zoom changes.
  const [nodeRef, dimension] = useContainerDimensions();
  const zoom = props.zoom ?? 0;
  const width = useCardWidth(dimension.width, zoom, SCENE_ZOOM_WIDTHS);
  const gridRef = props.gridRef;
  const setRef = React.useCallback(
    (element: HTMLDivElement | null): void => {
      nodeRef.current = element;
      gridRef?.(element);
    },
    [nodeRef, gridRef]
  );
  return (
    <div
      className={`sdl-card-grid${props.className ? ` ${props.className}` : ""}`}
      data-zoom={String(zoom)}
      ref={setRef}
    >
      <CardWidthContext.Provider value={width}>
        {props.children}
      </CardWidthContext.Provider>
    </div>
  );
}

/** The page edges a list offers the scene dialog. */
export interface ListTurn {
  /** Move to `page`; resolve once its rows are on screen. */
  turnTo(page: number): Promise<void> | void;
  /** Whether page `page` exists. */
  canTurn(page: number): boolean;
  /** Whether the card the dialog was opened from belongs to this list. */
  owns?(anchor: Element | null): boolean;
}

export function SceneListView(props: {
  toolbar?: unknown;
  /** A one-line notice between the index and the list (errors). */
  notice?: unknown;
  /** The cards' grid — the caller renders the cards. */
  children?: unknown;
  page: number;
  perPage: number;
  total: number;
  /** The total is a reach, not a confirmed count: draw it as `~N` or `N+`. */
  totalIsApproximate?: boolean;
  /** How to draw that reach; `~` is the default, `+` means "at least". */
  approximateMarker?: "~" | "+";
  /** Tooltip and accessible label for the marker. */
  approximateTitle?: string;
  /** A mark beside the index, for a total the page could not fully know. */
  totalNote?: unknown;
  /** The rows this page holds, when a server-paged window can come up short. */
  rowsOnPage?: number;
  /** The pages a jump may open; "next" walks past them. */
  jumpPages?: number;
  /** A read is in flight: Stash's panel replaces the grid, index and all. */
  loading?: boolean;
  /** A read failed: the panel replaces the grid, with a Retry. */
  error?: string | null;
  onRetry?: () => void;
  /**
   * The list is empty and the reader deserves a sentence. Undefined keeps the
   * bare empty grid the tab deliberately shows.
   */
  empty?: string;
  /** A note under the index (native's `metadataByline`). */
  byline?: unknown;
  onPage(page: number): void;
  /** The list's grid, for the dialog's page turn (see `ListTurn`). */
  gridRef?: { current: HTMLDivElement | null };
  /** The dialog's page edges; absent when the list does not offer them. */
  turn?: ListTurn;
  /** The host's pager registry (the Discover page's; see `features/discover/context`). */
  registerPager?: (pager: ListPager) => (() => void) | undefined;
  /**
   * The filter sidebar, drawn beside the toolbar and the grid. Absent for a
   * list with no filter (the performers view).
   */
  sidebar?: unknown;
  sidebarOpen?: boolean;
  /** The chips row, under the toolbar: the applied criteria as a summary. */
  tags?: unknown;
  /** Closes the sidebar from the content side (the toolbar's own toggle). */
  onToggleSidebar?: () => void;
}): unknown {
  // The dialog turns pages from outside React: it reads the list's page and
  // its turn through refs, so the registration below happens once while
  // mounted rather than on every repaint.
  const pageRef = React.useRef(props.page);
  pageRef.current = props.page;
  const turnRef = React.useRef(props.turn);
  turnRef.current = props.turn;
  const gridRef = React.useRef(props.gridRef);
  gridRef.current = props.gridRef;
  const registerRef = React.useRef(props.registerPager);
  registerRef.current = props.registerPager;

  React.useEffect(() => {
    const register = registerRef.current;
    if (!register) return;
    const unregister = register({
      owns: (anchor) => {
        const turn = turnRef.current;
        if (!turn) return false;
        return turn.owns ? turn.owns(anchor) : true;
      },
      canTurn: (delta) => {
        const turn = turnRef.current;
        return !!turn && turn.canTurn(pageRef.current + delta);
      },
      turn: async (delta) => {
        const turn = turnRef.current;
        if (!turn) return null;
        const next = pageRef.current + delta;
        if (!turn.canTurn(next)) return null;
        // The turn repaints inside `flushSync` where the host supports it, so
        // the new page's cards are in the DOM by the time it resolves.
        await turn.turnTo(next);
        const cards =
          gridRef.current?.current?.querySelectorAll<HTMLElement>(
            ".sdl-scene-card"
          );
        if (!cards?.length) return null;
        return delta > 0
          ? (cards[0] ?? null)
          : (cards[cards.length - 1] ?? null);
      },
    });
    return () => {
      if (typeof unregister === "function") unregister();
    };
  }, []);

  const content = (
    <>
      {props.toolbar}
      {props.tags ? <div className="sdl-filter-tags">{props.tags}</div> : null}
      <div className="sdl-tab-index">
        <PaginationIndex
          loading={props.loading === true}
          itemsPerPage={props.perPage}
          currentPage={props.page}
          totalItems={props.total}
          rowCount={props.rowsOnPage}
          metadataByline={props.byline}
          totalIsApproximate={props.totalIsApproximate}
          approximateMarker={props.approximateMarker}
          approximateTitle={props.approximateTitle}
        />
        {props.totalNote}
      </div>
      {props.notice}
      {props.error ? (
        // An error outranks a read in flight: it is the answer to the last
        // one, and a retry clears it before the spinner takes over.
        <StatePanel kind="error" message={props.error} retry={props.onRetry} />
      ) : props.loading ? (
        <StatePanel kind="loading" />
      ) : props.total === 0 && props.empty ? (
        <StatePanel kind="empty" message={props.empty} />
      ) : (
        props.children
      )}
      {props.total > props.perPage ? (
        <div className="sdl-tab-footer">
          <div className="sdl-pager">
            <Pagination
              itemsPerPage={props.perPage}
              currentPage={props.page}
              totalItems={props.total}
              onChangePage={props.onPage}
              pagePopupPlacement="top"
              jumpLimit={props.jumpPages}
            />
          </div>
        </div>
      ) : null}
    </>
  );

  if (props.sidebar === undefined) return content;

  // The sidebar stays in the tree when it is closed: Stash's own stylesheet
  // pushes it out with a negative margin and sizes the content off the
  // sibling (`.sidebar + div`, `> :nth-child(2)`). Unmounting it would make
  // the content a first child, lose its flex-grow, and squeeze the toolbar
  // into a column — which is exactly what "closed" looked like before.
  return (
    <SidebarPane hideSidebar={props.sidebarOpen !== true}>
      {props.sidebar}
      <SidebarPaneContent onSidebarToggle={() => props.onToggleSidebar?.()}>
        {content}
      </SidebarPaneContent>
    </SidebarPane>
  );
}
