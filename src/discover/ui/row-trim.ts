/**
 * Keeps a card grid to a fixed number of visible rows.
 *
 * The overview modules show one to three rows no matter how many cards fit
 * across; the column count can only come from a laid-out grid, so this runs
 * after every render and measures the first row. The page repaints on width
 * changes, which re-runs it; a height-only resize (a phone's address bar) does
 * not, so the scroll position survives.
 */
import { React } from "@/ui/react";

export function useRowTrim(rows: number | null | undefined): {
  current: HTMLDivElement | null;
} {
  const ref = React.useRef<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid || !rows || !grid.children.length) return;
    const children = Array.prototype.slice.call(grid.children) as HTMLElement[];
    for (const child of children) child.style.display = "";
    const top = children[0]?.offsetTop ?? 0;
    let columns = 0;
    for (const child of children) {
      if (child.offsetTop === top) columns++;
      else break;
    }
    if (columns < 1) columns = 1;
    for (const child of children.slice(columns * rows)) {
      child.style.display = "none";
    }
  });
  return ref;
}
