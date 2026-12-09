/**
 * The colour each ribbon kind wears.
 *
 * RGBA throughout. The three performer tones are their hue mixed over black
 * (62% for `new` and `rank`, 58% for `co`); the values are written out because
 * an inline style is applied as-is, with no `color-mix` step to run.
 *
 * The scene card's kinds and the dialog's swatches read the same map, so the
 * order dialog shows exactly the tone the card draws.
 */

export type RibbonColorKind =
  | "preview"
  | "wanted"
  | "ignored"
  | "owned"
  | "rank"
  | "new"
  | "co";

export const RIBBON_COLOR: Record<RibbonColorKind, string> = {
  preview: "rgba(87, 58, 174, 0.9)",
  wanted: "rgba(37, 99, 235, 0.9)",
  ignored: "rgba(202, 138, 4, 0.92)",
  owned: "rgba(71, 85, 105, 0.9)",
  rank: "rgba(148, 42, 42, 1)",
  new: "rgba(32, 131, 95, 1)",
  co: "rgba(142, 66, 106, 1)",
};
