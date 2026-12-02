import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";

/**
 * Newest and Trending are read one window at a time: the page number is the
 * read's offset, and the pager's extent comes from the server's counters
 * rather than from the rows in hand. The bug this guards against is the one
 * that shipped: a single thirty-row read, a pager computed from those rows,
 * and no way off page one.
 */
test("pages the newest list in windows", async ({ page }) => {
  await installGraphQLRouter(page);
  await page.goto("/plugins/stashDiscoverLite/scenes?mode=newest");
  await expect(page.locator(".sdl-dp-page")).toBeVisible({ timeout: 20_000 });

  const cards = page.locator(".sdl-dp-page .sdl-scene-card");
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });

  const pager = page.locator(".sdl-tab-footer .sdl-pager");
  await expect(pager).toBeVisible({ timeout: 30_000 });

  // The index shows the list's reach — the source capped at the 2,000 rows a
  // stream keeps — not how many rows are already in the store.
  const index = page.locator(".sdl-dp-page .paginationIndex");
  await expect(index).toContainText(/of 2[,\s]?000/, { timeout: 30_000 });

  const before = await cards.first().innerText();
  // The pager is compact at 50 pages: first, previous, a "1 of 50" opener,
  // its dropdown, next and last. Next carries Stash's own `>` label.
  await pager.locator('button:text-is(">")').click();

  // The rows change, and the page is named in the address — a reload or a
  // link opens the page the reader was on.
  await expect(cards.first()).not.toHaveText(before, { timeout: 30_000 });
  await expect(page).toHaveURL(/\/scenes\?mode=newest&.*p=2$/, {
    timeout: 30_000,
  });

  // A reload lands on page 2 without a click.
  await page.reload();
  await expect(page.locator(".sdl-dp-page")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".sdl-dp-page .paginationIndex")).toContainText(
    /^41-/,
    { timeout: 30_000 }
  );
});
