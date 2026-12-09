import { expect, test } from "@playwright/test";

/**
 * The nav entry and the route shell are registered synchronously by the main
 * bundle, while the page itself arrives later in its own script — the two
 * halves are the part of this plugin most sensitive to load-order changes.
 */

test("the nav entry opens the Discover page", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".sdl-nav-item")).toBeVisible({ timeout: 20_000 });
  await page.locator(".sdl-nav-item").click();

  await expect(page).toHaveURL(/\/plugins\/stashDiscoverLite/);
  await expect(page.locator(".sdl-dp-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".sdl-dp-page .sdl-dp-tab").first()).toBeVisible({
    timeout: 30_000,
  });
});

test("a direct link renders the page module", async ({ page }) => {
  await page.goto("/plugins/stashDiscoverLite");

  await expect(page.locator(".sdl-dp-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".sdl-dp-page .sdl-dp-tab").first()).toBeVisible({
    timeout: 30_000,
  });
});

/**
 * The shell test above passes even when the page fails to load a single
 * dataset — which is exactly how a broken source lookup once shipped. This one
 * waits for the overview's modules and fails on a load error.
 */
test("the overview renders modules instead of a load error", async ({
  page,
}) => {
  await page.goto("/plugins/stashDiscoverLite");
  await expect(page.locator(".sdl-dp-page")).toBeVisible({ timeout: 20_000 });

  await expect(page.locator(".sdl-dp-sec").first()).toBeVisible({
    timeout: 30_000,
  });
  // The panels are Stash's own; a failed read is the one that draws
  // `ErrorMessage`, so its absence means every module answered.
  await expect(page.locator(".ErrorMessage")).toHaveCount(0);
});
