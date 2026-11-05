import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";
import { openDiscoverTab, openPerformer } from "../helpers";

/**
 * The tab is injected into Stash's own tab bar and has to survive switching
 * away and back — the SPA keeps the native pane around, and the plugin restores
 * it by hand when React does not re-render.
 */
test("injects the Discover tab and keeps it working across switches", async ({
  page,
}) => {
  await installGraphQLRouter(page);
  await openPerformer(page, "1");

  await expect(page.locator(".sdr-nav-link")).toHaveText("Discover");

  await openDiscoverTab(page);

  // The status bar is the React-owned part of the pane; the grid below it is
  // still the DOM renderer.
  await expect(page.locator(".sdr-tab-status")).toBeVisible();
  await expect(page.locator(".sdr-tab-status")).toContainText("Sync catalog");

  // The count line and pager are the second React surface.
  await expect(
    page.locator(".sdr-tab-footer-host .sdr-count-info")
  ).toContainText("Page 1 of 1");
  await expect(page.locator(".sdr-tab-footer-host .pagination")).toBeVisible();

  // The toolbar is React-owned too; searching narrows the cache and the footer
  // reports the match count.
  const search = page.locator(
    ".sdr-tab-toolbar-host input.clearable-text-field"
  );
  await expect(search).toBeVisible();
  // The toolbar uses Stash's Font Awesome rather than copied SVG paths.
  await expect(
    page.locator(".sdr-tab-toolbar-host svg.svg-inline--fa").first()
  ).toBeVisible();
  await expect(
    page.locator(".sdr-tab-toolbar-host .sdr-tabsel-btn svg.svg-inline--fa")
  ).toBeVisible();
  await search.fill("zzz-no-such-scene");
  // Zero matches swaps the grid for the no-match panel; the footer hides with
  // the rest of the content path.
  await expect(page.locator(".sdr-tab-panel-host .sdr-panel")).toContainText(
    "No matching scenes"
  );
  await search.fill("");
  await expect(
    page.locator(".sdr-tab-footer-host .sdr-count-info")
  ).toContainText("1 total");
  await expect(page.locator(".sdr-tab-pane .sdr-scene-card")).toHaveCount(1);

  // ABC-001 is owned locally, ABC-002 is not: exactly one card must render.
  await expect(page.locator(".sdr-tab-pane .sdr-scene-card")).toHaveCount(1);
  await expect(page.locator(".sdr-tab-pane")).toContainText("Unowned Scene");

  // Leave for a native tab, then come back.
  await page
    .locator(".performer-tabs .nav-link:not(.sdr-nav-link)")
    .first()
    .click();
  await expect(page.locator(".sdr-tab-pane")).toBeHidden();

  await page.locator(".sdr-nav-link").click();
  await expect(page.locator(".sdr-tab-pane")).toBeVisible();
  await expect(page.locator(".sdr-tab-pane .sdr-scene-card")).toHaveCount(1);
});
