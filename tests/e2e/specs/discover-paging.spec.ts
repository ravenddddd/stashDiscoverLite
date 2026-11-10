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
  await page.goto("/plugins/stashDiscoverLite/newest");
  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 20_000 });

  const cards = page.locator(".sdr-dp-page .sdr-scene-card");
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });

  const pager = page.locator(".sdr-tab-footer .sdr-pager");
  await expect(pager).toBeVisible({ timeout: 30_000 });

  const before = await cards.first().innerText();
  // The pager's buttons are, in order: first, previous, next, last.
  await pager.locator("button").nth(2).click();

  // The rows change without the address moving: the page number is the read's
  // window, not a slice of something already in hand.
  await expect(cards.first()).not.toHaveText(before, { timeout: 30_000 });
  await expect(page).toHaveURL(/\/newest$/);
});
