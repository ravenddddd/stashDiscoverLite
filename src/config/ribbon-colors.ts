/**
 * The colour each ribbon tone wears.
 *
 * Two families share the map. The scene card's ribbons use `preview`,
 * `wanted`, `ignored`, `owned` and `rank` (the ranking's own red). The
 * performer card's badge uses `new` and `co`, each its hue mixed over black
 * (62% and 58%); those two are written out because an inline style applies
 * the value as-is, with no `color-mix` step to run.
 *
 * The scene card's kinds and the dialog's swatches read the same map, so the
 * order dialog shows exactly the tone the card draws.
 */

type RibbonTone =
  | "preview"
  | "wanted"
  | "ignored"
  | "owned"
  | "rank"
  | "new"
  | "co";

export const RIBBON_COLOR: Record<RibbonTone, string> = {
  preview: "rgba(87, 58, 174, 0.9)",
  wanted: "rgba(37, 99, 235, 0.9)",
  ignored: "rgba(202, 138, 4, 0.92)",
  owned: "rgba(71, 85, 105, 0.9)",
  rank: "rgba(148, 42, 42, 1)",
  new: "rgba(32, 131, 95, 1)",
  co: "rgba(142, 66, 106, 1)",
};
