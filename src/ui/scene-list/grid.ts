/**
 * The zoom layout of the plugin's card grids.
 *
 * Native SceneCardGrid sizes its cards with an inline width derived from the
 * container and the zoom level; the Discover page's grids are CSS grid and are
 * skipped (their columns come from the stylesheet). Moved out of the deleted
 * DOM renderer unchanged.
 */
// Native SceneCardGrid zoom formula:
//   maxUsable = containerWidth - 30
//   cols      = ceil(maxUsable / zoomWidths[zoom])
//   cardWidth = maxUsable / cols - 10   (cards carry 5px margins → 10px gap)
const ZOOM_WIDTHS = [280, 340, 480, 640];
/** Native PerformerCardGrid's widths (`lib/PerformerCardGrid`). */
const PERF_ZOOM_WIDTHS = [240, 300, 375, 470];

/**
 * Layout every rendered card grid (performer tab + discover page). Each grid
 * records its own zoom in data-zoom at render time, so one call — including
 * from the window resize handler — relayouts them all.
 */
export function layoutCardGrid(): void {
  // The page's vertical scrollbar narrows the grid when its content is long
  // enough to scroll. Counting with that 15px missing can put two lists of the
  // same width in different column buckets (a short tag page scrolled into
  // four columns, the long scenes list into three), so the count is computed
  // from the width the page would have without it; the card width still uses
  // the real one, so the row fits either way.
  const viewport = document.documentElement?.clientWidth ?? 0;
  const scrollbar =
    viewport > 0 ? Math.max(0, window.innerWidth - viewport) : 0;
  document.querySelectorAll(".sdl-card-grid").forEach((grid) => {
    const cards = grid.querySelectorAll(".scene-card");
    // CSS grid containers (discover modules, narrow performer modal) size their
    // columns by track; clear any stale inline width and skip them.
    if (getComputedStyle(grid).display === "grid") {
      cards.forEach((card) => {
        (card as HTMLElement).style.width = "";
      });
      return;
    }
    // A hidden grid has no width to measure (the tab's pane is display:none
    // until it is opened, and its data may have arrived first). Sizing now
    // would write the minimum width and keep it; leave the cards unsized and
    // let the pass that runs when the pane is shown size them.
    if (!grid.clientWidth) {
      cards.forEach((card) => {
        (card as HTMLElement).style.width = "";
      });
      return;
    }
    // On a narrow screen the native Stash card is single-column and full width
    // (measured at ≤576: container − 10px); the old formula subtracted 30px.
    // Only the performer/studio tab reaches this branch — the discover page
    // grids are CSS grid and skipped above.
    const narrowNative =
      window.innerWidth <= 576 &&
      !grid.closest(".sdl-dp-page") &&
      !grid.closest(".sdl-dp-modal-scenes");
    let zoom = parseInt(grid.getAttribute("data-zoom") || "0", 10);
    if (Number.isNaN(zoom)) zoom = 0;
    let cardW = 0;
    if (narrowNative) {
      cardW = Math.max(120, grid.clientWidth - 10);
    } else {
      const maxUsable = Math.max(120, grid.clientWidth - 30);
      const baseWidth = ZOOM_WIDTHS[zoom] ?? ZOOM_WIDTHS[0] ?? 280;
      const counting = Math.max(120, grid.clientWidth + scrollbar - 30);
      const cols = Math.max(1, Math.ceil(counting / baseWidth));
      cardW = maxUsable / cols - 10;
    }
    cards.forEach((card) => {
      (card as HTMLElement).style.width = cardW + "px";
    });
  });

  // The performers view's grid is CSS grid (the cards are Stash's performer
  // cards, sized by their track) but its zoom still changes the column count,
  // with the native performer widths. The overview's module rows have no zoom
  // and no marker class, so they keep the stylesheet's tracks.
  document.querySelectorAll(".sdl-perf-grid").forEach((grid) => {
    const element = grid as HTMLElement;
    // A hidden grid has no width; the narrow layout is the stylesheet's.
    if (!element.clientWidth || window.innerWidth <= 576) {
      element.style.gridTemplateColumns = "";
      return;
    }
    let zoom = parseInt(element.getAttribute("data-zoom") || "0", 10);
    if (Number.isNaN(zoom)) zoom = 0;
    const width = PERF_ZOOM_WIDTHS[zoom] ?? PERF_ZOOM_WIDTHS[0] ?? 240;
    const usable = Math.max(120, element.clientWidth + scrollbar - 30);
    const cols = Math.max(1, Math.ceil(usable / width));
    element.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  });
}
