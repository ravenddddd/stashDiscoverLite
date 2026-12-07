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
 * Closing the dialog must leave the address on the Discover tab. The dialog does
 * not touch history at all, so the address seen before opening is the address
 * that survives every close path.
 *
 * Back is different now: it is a normal page navigation instead of a dialog
 * close. The dialog is still torn down on the popstate, so it cannot linger on
 * the previous route.
 */
const DISCOVER_URL = /\/performers\/1\?tab=discover$/;

test("closing the scene dialog keeps the Discover address", async ({
  page,
}) => {
  await removeCatalogScenes(page, ["box-url"]);
  await seedCatalog(page, [
    {
      id: "box-url",
      code: "ABC-010",
      title: "URL Scene",
      release_date: "2026-10-02",
      duration: 1800,
      performers: [{ id: STASH_ID, name: "Test Performer" }],
      images: ["https://example.test/a.svg"],
    },
  ]);
  await replaceOwned(page, ["code:abc-001"]);
  await installGraphQLRouter(page);
  await page.route("https://example.test/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="538"></svg>',
    })
  );

  await openPerformer(page, "1");
  await openDiscoverTab(page);
  expect(page.url()).toMatch(DISCOVER_URL);

  const openSceneDialog = async () => {
    await page.locator(".sdl-tab-pane .sdl-scene-card").first().click();
    await expect(page.locator(".sdl-scene-dialog")).toBeVisible();
  };

  await openSceneDialog();
  // Stash's Bootstrap renders the header's close control as a plain button.
  await page.locator(".sdl-scene-dialog .modal-header button").first().click();
  await expect(page.locator(".sdl-scene-dialog")).toHaveCount(0);
  await expect.poll(() => page.url()).toMatch(DISCOVER_URL);

  await openSceneDialog();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sdl-scene-dialog")).toHaveCount(0);
  await expect.poll(() => page.url()).toMatch(DISCOVER_URL);

  await openSceneDialog();
  await page.mouse.click(5, 5);
  await expect(page.locator(".sdl-scene-dialog")).toHaveCount(0);
  await expect.poll(() => page.url()).toMatch(DISCOVER_URL);

  // Back is a page navigation now; the dialog must not outlive the route.
  await openSceneDialog();
  await page.goBack();
  await expect(page.locator(".sdl-scene-dialog")).toHaveCount(0);

  await removeCatalogScenes(page, ["box-url"]);
});
