/**
 * The Discover page's scene grid.
 *
 * The card is the shared native `@/ui/scene-card`, rendered by
 * `./scene-cards.tsx`; this module is the thin seam the views call, and the
 * place their options are declared.
 */
import { el } from "../ui/dom";
import { mountSceneGrid } from "./scene-cards";

export interface SceneItem {
  endpoint: string;
  scene: {
    id: string | number;
    release_date?: string | null;
    [key: string]: unknown;
  };
  hasLocalPerformer?: boolean;
  [key: string]: unknown;
}

export interface DecorateOptions {
  /** Show the countdown badge instead of the preview pill. */
  days?: boolean;
  /** Mark scenes whose performer is in the library. */
  inlib?: boolean;
  /** Track the unread border and clear it on open. */
  unread?: boolean;
}

export type GridOptions = DecorateOptions;

export function sceneGrid(
  items: SceneItem[],
  options: GridOptions = {}
): HTMLElement {
  const grid = el("div", "sdr-card-grid");
  grid.setAttribute("data-zoom", "0");
  mountSceneGrid(grid, items, options);
  return grid;
}
