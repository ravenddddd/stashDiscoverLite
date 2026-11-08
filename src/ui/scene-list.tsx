/**
 * The card grid and the list shell, shared by the injected tab and the
 * Discover performer page.
 *
 * Both used to draw their own chrome. The injected tab's shape won: the same
 * `filtered-list-toolbar` above, the same "1-24 of 100" index line, the same
 * flex grid whose card widths `layoutCardGrid` writes (`data-zoom`), and the
 * same sticky footer pager. The callers own the behaviour — which cards, what
 * a click does, how paging loads — and hand the pieces in.
 */
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";

export function SceneGrid(props: {
  zoom?: number;
  className?: string;
  /** Render the zoom layout after the cards land. */
  gridRef?: (element: HTMLDivElement | null) => void;
  children?: unknown;
}): unknown {
  return (
    <div
      className={`sdr-card-grid${props.className ? ` ${props.className}` : ""}`}
      data-zoom={String(props.zoom ?? 0)}
      ref={props.gridRef}
    >
      {props.children}
    </div>
  );
}

export function SceneList(props: {
  toolbar?: unknown;
  /** A one-line notice between the toolbar and the list (errors, ignored). */
  notice?: unknown;
  /** The result index: Stash's `PaginationIndex`. */
  index?: unknown;
  /** The sticky footer pager. */
  pager?: unknown;
  children?: unknown;
}): unknown {
  return (
    <>
      {props.toolbar}
      <div className="sdr-tab-index">{props.index}</div>
      {props.notice}
      {props.children}
      <div className="sdr-tab-footer">{props.pager}</div>
    </>
  );
}
