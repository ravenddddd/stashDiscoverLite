import { expect, test } from "@playwright/test";

import { installGraphQLRouter } from "../graphql-router";
import { openDiscoverTab, openPerformer } from "../helpers";
import {
  STASH_ID,
  removeCatalogScenes,
  replaceOwned,
  seedCatalog,
} from "../store";

/**
 * The tab is injected into Stash's own tab bar and has to survive switching
 * away and back — the SPA keeps the native pane around, and the plugin restores
 * it by hand when React does not re-render.
 */
test("injects the Discover tab and keeps it working across switches", async ({
  page,
}) => {
  // Seed one catalog row for the fixture performer so the tab takes the
  // catalog path (the tab makes no live box request any more).
  await removeCatalogScenes(page, ["box-2"]);
  await seedCatalog(page, [
    {
      id: "box-2",
      code: "ABC-002",
      title: "Unowned Scene",
      release_date: "2026-10-02",
      duration: 1800,
      studio: { id: "studio-1", name: "Test Studio" },
      details: "",
      images: [],
      urls: [],
      tags: [{ id: "tag-1", name: "Tag One" }],
      performers: [{ id: STASH_ID, name: "Test Performer" }],
    },
  ]);
  await replaceOwned(page, ["code:abc-001"]);

  await installGraphQLRouter(page);
  await openPerformer(page, "1");

  // Stash's own tab shape: the label, then the count of what the tab lists.
  await expect(page.locator(".sdr-nav-link")).toContainText("Discover");

  await openDiscoverTab(page);

  // Messages are formatted by Stash's react-intl; a Stash that does not expose
  // it would silently drop the plugin to its plain-substitution fallback.
  expect(
    await page.evaluate(() => {
      const intl = (
        window as unknown as {
          PluginApi?: { libraries?: { Intl?: { createIntl?: unknown } } };
        }
      ).PluginApi?.libraries?.Intl;
      return typeof intl?.createIntl;
    })
  ).toBe("function");

  // The tab has its own address; reloading that URL reopens it.
  await expect(page).toHaveURL(/\/performers\/1\?tab=discover$/);

  // The count line and pager are the second React surface.
  await expect(page.locator(".sdr-tab-pane .paginationIndex")).toContainText(
    "1-1 of 1"
  );
  // The badge carries the same count, in Stash's `TabTitleCounter` shape.
  await expect(page.locator(".sdr-nav-link .badge")).toHaveText("1");

  // The toolbar is React-owned too; searching narrows the cache and the footer
  // reports the match count.
  const search = page.locator(
    ".sdr-tab-pane .filtered-list-toolbar input.clearable-text-field"
  );
  await expect(search).toBeVisible();
  // The toolbar uses Stash's Font Awesome rather than copied SVG paths.
  await expect(
    page
      .locator(".sdr-tab-pane .filtered-list-toolbar svg.svg-inline--fa")
      .first()
  ).toBeVisible();
  await search.fill("zzz-no-such-scene");
  // A search miss is the native empty result: no panel, just 0-0 of 0.
  await expect(page.locator(".sdr-tab-pane .paginationIndex")).toContainText(
    "0-0 of 0"
  );
  await expect(page.locator(".sdr-tab-pane .sdr-panel")).toHaveCount(0);
  await search.fill("");
  await expect(page.locator(".sdr-tab-pane .paginationIndex")).toContainText(
    "1-1 of 1"
  );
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

  // Native card checkbox enters multi-select directly.
  const check = page.locator(".sdr-tab-pane .sdr-scene-card .card-check");
  await expect(check).toHaveCount(1);
  await check.check();
  await expect(page.locator(".sdr-tab-pane .sdr-scene-card")).toHaveClass(
    /is-sel/
  );
  await expect(page.locator(".sdr-tabsel")).toBeVisible();
  // The bar is React-owned: one native control group, the count, and the two
  // actions, all rendered from the native Button/ButtonGroup.
  await expect(page.locator(".sdr-tabsel .btn-group > .btn")).toHaveCount(3);
  await expect(page.locator(".sdr-tabsel .sdr-tabsel-count")).toHaveText("1");
  await expect(page.locator(".sdr-tabsel .sdr-tabsel-ignore")).toHaveText(
    "Ignore"
  );
  await check.uncheck();
  await expect(page.locator(".sdr-tabsel")).toHaveCount(0);

  await removeCatalogScenes(page, ["box-2"]);
});
