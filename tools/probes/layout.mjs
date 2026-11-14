/**
 * The list page's geometry: the filter column, the content beside it, the grid.
 *
 * `node tools/probes/layout.mjs [mode]` — prints the boxes it measured, so a
 * layout claim ("the column reaches the page edge") can be checked instead of
 * eyeballed.
 */
import { box, open } from "./lib.mjs";

const mode = process.argv[2] || "newest";
const { page, close } = await open(
  `/plugins/stashDiscoverLite/films?mode=${mode}`
);
await page.waitForSelector(".sdl-filter-pane", { timeout: 30_000 });
await page.waitForTimeout(1200);

const measured = {
  page: await box(page, ".sdl-dp-page"),
  sidebar: await box(page, ".sdl-filter-pane > .sidebar"),
  content: await box(page, ".sdl-filter-pane-content"),
  grid: await box(page, ".sdl-card-grid"),
  toggle: await box(page, ".sidebar-toggle-button"),
};
console.log(JSON.stringify(measured, null, 2));
await close();
