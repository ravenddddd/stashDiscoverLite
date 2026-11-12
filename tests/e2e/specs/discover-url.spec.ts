import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";

/**
 * The tab marks itself with `?tab=discover`; Stash ignores the parameter, so a
 * reload keeps the marker and the tab reopens. Leaving for a native tab drops
 * it without touching that tab's own path.
 */
test("a ?tab=discover link opens the tab and keeps the marker", async ({
  page,
}) => {
  await installGraphQLRouter(page);
  await page.goto("/performers/2?tab=discover");

  await expect(page.locator(".sdl-tab")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".sdl-tab-pane")).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/performers\/2\?tab=discover$/);

  await page
    .locator(".performer-tabs .nav-link:not(.sdl-nav-link)")
    .first()
    .click();
  await expect(page).not.toHaveURL(/tab=discover/);
});
