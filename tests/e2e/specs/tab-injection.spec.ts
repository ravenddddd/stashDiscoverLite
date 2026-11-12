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
  await expect(page.locator(".sdl-nav-link")).toContainText("Discover");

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

  // The count line reads the source's total, which the backend asks the real
  // stash-box for; the fixture performer's id does not exist there, so it is
  // 0 and the pager says "0-0 of 0" even though the seeded row renders. What
  // this spec can assert is the row itself. The catalog is shared with other
  // specs and the user's own rows, so the seed is found by its title.
  const card = page.locator(".sdl-tab-pane .sdl-scene-card", {
    hasText: "Unowned Scene",
  });
  await expect(card).toHaveCount(1);

  // The toolbar is React-owned, but its search and sort stay locked until the
  // stream is complete (the Scan task); the synthetic performer cannot reach
  // that state against the real box, so this spec does not exercise the search
  // field. The toolbar itself is covered by the DOM tests and catalog-empty.
  await expect(
    page.locator(".sdl-tab-pane .filtered-list-toolbar")
  ).toBeVisible();

  // ABC-001 is owned locally, ABC-002 is not: the seeded row must render.
  await expect(page.locator(".sdl-tab-pane")).toContainText("Unowned Scene");

  // Leave for a native tab, then come back.
  await page
    .locator(".performer-tabs .nav-link:not(.sdl-nav-link)")
    .first()
    .click();
  await expect(page.locator(".sdl-tab-pane")).toBeHidden();

  await page.locator(".sdl-nav-link").click();
  await expect(page.locator(".sdl-tab-pane")).toBeVisible();
  await expect(card).toHaveCount(1);

  // Native card checkbox enters multi-select directly.
  const check = card.locator(".card-check");
  await expect(check).toHaveCount(1);
  await check.check();
  await expect(card).toHaveClass(/is-sel/);
  await expect(page.locator(".sdl-tabsel")).toBeVisible();
  // The bar is React-owned: one native control group, the count, and the two
  // actions, all rendered from the native Button/ButtonGroup.
  await expect(page.locator(".sdl-tabsel .btn-group > .btn")).toHaveCount(3);
  await expect(page.locator(".sdl-tabsel .sdl-tabsel-count")).toHaveText("1");
  await expect(page.locator(".sdl-tabsel .sdl-tabsel-ignore")).toHaveText(
    "Ignore"
  );
  await check.uncheck();
  await expect(page.locator(".sdl-tabsel")).toHaveCount(0);

  await removeCatalogScenes(page, ["box-2"]);
});
