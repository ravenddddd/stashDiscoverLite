import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";
import { openDiscoverTab, openPerformer } from "../helpers";

/**
 * A performer with no stash-box link at all is not an empty result set: there
 * is no list to ask for. The pane says so in one centered note — with the way
 * to link the performer — and draws none of the chrome that would describe a
 * result set.
 */
test("explains a tab with nothing linked", async ({ page }) => {
  await installGraphQLRouter(page);
  await openPerformer(page, "2");
  await openDiscoverTab(page);

  const note = page.locator(".sdr-tab-pane .sdr-source-hint");
  await expect(note).toBeVisible({ timeout: 30_000 });
  // The note names the problem and offers the way out (Stash's own edit
  // panel, where the link is added).
  await expect(note.locator("h4")).not.toBeEmpty();
  await expect(note.locator("button")).toBeVisible();

  // No result set to describe: no toolbar, index, grid or cards.
  await expect(
    page.locator(".sdr-tab-pane .filtered-list-toolbar")
  ).toHaveCount(0);
  await expect(page.locator(".sdr-tab-pane .paginationIndex")).toHaveCount(0);
  await expect(page.locator(".sdr-tab-pane .sdr-card-grid")).toHaveCount(0);
  await expect(page.locator(".sdr-tab-pane .sdr-scene-card")).toHaveCount(0);
});
