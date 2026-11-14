/**
 * The shared bits of the live probes.
 *
 * A probe drives the real page on a running Stash and prints measurements; it
 * is not a test and not part of `pnpm test`. They were written by hand several
 * times during the filter work and are kept because "measure, don't guess" is
 * the only way some of these bugs were found (a viewport-fixed column, a picker
 * asking every source, a module sliced to zero rows).
 *
 * They read `.env` for STASH_URL and STASH_API_KEY, and use the system Chrome
 * because the Playwright browser cache may be empty.
 *
 * Read-only in what they ask of the plugin — but note the plugin's own reads
 * write: catalog.stream stores pages in its SQLite file. Run them against the
 * test instance (:9997), never the live library.
 */
import fs from "node:fs";
import { chromium } from "@playwright/test";

export function env() {
  const found = {};
  if (!fs.existsSync(".env")) return found;
  for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) found[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return found;
}

export async function open(path, viewport = { width: 1920, height: 950 }) {
  const vars = env();
  const base = (vars.STASH_URL || "http://stash.local:9997").replace(/\/+$/, "");
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport,
    extraHTTPHeaders: vars.STASH_API_KEY ? { ApiKey: vars.STASH_API_KEY } : {},
  });
  await page.goto(base + path, { waitUntil: "networkidle" });
  return { browser, page, close: () => browser.close() };
}

/** A bounding box, rounded, for a selector; null when it is not on screen. */
export function box(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      position: cs.position,
      marginTop: cs.marginTop,
      display: cs.display,
    };
  }, selector);
}
