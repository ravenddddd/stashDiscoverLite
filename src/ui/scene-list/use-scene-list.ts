/**
 * The wiring every scene list shares: the grid's zoom and ref, the dialog's
 * page edges, the pager's page turn and the shell's props.
 *
 * A surface supplies only its window — which page is on screen, how many the
 * list has, what a turn reads — and gets back the props `SceneListView` takes.
 * The Discover feeds, the entity pages, the injected tab and the search pane
 * used to spell this out each; the differences they keep are the numbers and
 * how a page is written back (an address, a controller, local state).
 */
import { flushSyncWork, React } from "@/ui/react";
import { registerListPager } from "./pager";
import type { ListTurn } from "./view";

export interface SceneListWindow {
  /** The page on screen. */
  page: number;
  /** The pages the pager may show. */
  pages: number;
  perPage: number;
  /** The list's reach, as the index and the page count read it. */
  total: number;
  jumpPages?: number;
  /** The rows this window answered, when a page can come up short. */
  rowsOnPage?: number;
  loading?: boolean;
  error?: string | null;
  empty?: string;
  /**
   * Move to a page: write the number where the list keeps it (the address,
   * the controller) and read that window.
   */
  turnTo(page: number): void | Promise<void>;
  /** Repaint inside `flushSync` once the turn's rows are on screen. */
  repaint?(): void;
  /**
   * The whole turn, when the surface reads through a controller (the injected
   * tab): its `canTurn` is the controller's, not derived here.
   */
  turn?: ListTurn;
}

export interface SceneListHandles {
  /** The grid's zoom step, shared by the toolbar and the cards. */
  zoom: number;
  setZoom(zoom: number): void;
  /** Props for `SceneListView`, common to every list. */
  viewProps: {
    page: number;
    perPage: number;
    total: number;
    rowsOnPage?: number;
    jumpPages?: number;
    loading?: boolean;
    error?: string | null;
    empty?: string;
    turn: ListTurn;
    registerPager: typeof registerListPager;
    onPage(page: number): void;
  };
}

export function useSceneList(window: SceneListWindow): SceneListHandles {
  const [zoom, setZoom] = React.useState(1);
  const pageRef = React.useRef(window.page);
  pageRef.current = window.page;

  const turn: ListTurn = window.turn ?? {
    canTurn: (next) => next >= 1 && next <= window.pages,
    turnTo: async (next) => {
      await window.turnTo(next);
      flushSyncWork(() => window.repaint?.());
    },
  };

  return {
    zoom,
    setZoom,
    viewProps: {
      page: window.page,
      perPage: window.perPage,
      total: window.total,
      rowsOnPage: window.rowsOnPage,
      jumpPages: window.jumpPages,
      loading: window.loading,
      error: window.error,
      empty: window.empty,
      turn,
      registerPager: registerListPager,
      onPage: (next) => {
        if (next === pageRef.current) return;
        void window.turnTo(next);
      },
    },
  };
}
