import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";

/**
 * /performers/<id>/discover is not a route Stash knows; its loader redirects
 * to the default tab. The plugin records the intent from the initial
 * navigation URL, reopens its tab, and puts the path back afterwards.
 */
test("a /discover deep link opens the tab and keeps its URL", async ({
  page,
}) => {
  await installGraphQLRouter(page);
  await page.goto("/performers/2/discover");

  await expect(page.locator(".sdr-tab")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".sdr-tab-pane")).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/performers\/2\/discover$/);
});
