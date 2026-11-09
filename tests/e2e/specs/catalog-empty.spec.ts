import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";
import { openDiscoverTab, openPerformer } from "../helpers";

/**
 * A performer the catalog does not cover (here: no stash-box link at all) is
 * an empty result set — native Stash's "0-0 of 0" — with one strip above it
 * saying why the list cannot be asked for.
 */
test("shows the native empty result for an unlinked performer", async ({
  page,
}) => {
  await installGraphQLRouter(page);
  await openPerformer(page, "2");
  await openDiscoverTab(page);

  await expect(page.locator(".sdr-tab-pane .paginationIndex")).toContainText(
    "0-0 of 0"
  );
  await expect(page.locator(".sdr-tab-pane .sdr-panel")).toHaveCount(0);
  await expect(page.locator(".sdr-tab-pane .sdr-scene-card")).toHaveCount(0);

  // An empty grid keeps its height instead of collapsing against the pager.
  const grid = await page.locator(".sdr-tab-pane .sdr-card-grid").boundingBox();
  expect(grid?.height ?? 0).toBeGreaterThan(300);
});
