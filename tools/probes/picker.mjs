/**
 * A sidebar section's picker: how many candidates it offers, and how many carry
 * the cloud marker.
 *
 * `node tools/probes/picker.mjs [mode] [section-index]` — the index is the
 * section's position in the sidebar (0 studios, 1 performers, 2 tags, 3
 * duration). Prints the counts after the section has loaded.
 */
import { open } from "./lib.mjs";

const mode = process.argv[2] || "trending";
const index = Number(process.argv[3] ?? 1);
const { page, close } = await open(
  `/plugins/stashDiscoverLite/films?mode=${mode}`
);
await page.waitForSelector(".sdl-filter-pane", { timeout: 30_000 });
await page.waitForTimeout(1200);

const section = page.locator(".sidebar-list-filter").nth(index);
await section.locator(".collapse-button").click();
await page.waitForTimeout(1800);

const counts = await section.evaluate((el) => ({
  candidates: el.querySelectorAll(".unselected-object").length,
  clouds: el.querySelectorAll(".sdl-cloud").length,
  selected: el.querySelectorAll(".selected-object").length,
}));
console.log(JSON.stringify({ mode, section: index, ...counts }, null, 2));
await close();
