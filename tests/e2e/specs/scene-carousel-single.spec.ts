import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";
import { openDiscoverTab, openPerformer } from "../helpers";
import {
  STASH_ID,
  removeCatalogScenes,
  replaceOwned,
  seedCatalog,
} from "../store";

test("a scene with only a cover shows no carousel controls", async ({
  page,
}) => {
  await removeCatalogScenes(page, ["box-single"]);
  await seedCatalog(page, [
    {
      id: "box-single",
      code: "ABC-003",
      title: "Single Cover",
      release_date: "2026-10-02",
      duration: 1800,
      performers: [{ id: STASH_ID, name: "Test Performer" }],
      images: ["https://example.test/only.svg"],
    },
  ]);
  await replaceOwned(page, ["code:abc-001"]);
  await installGraphQLRouter(page);
  await page.route("https://example.test/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="538"><rect width="800" height="538" fill="#3a6ea5"/></svg>',
    })
  );
  await openPerformer(page, "1");
  await openDiscoverTab(page);
  await page.locator(".sdl-tab-pane .sdl-scene-card").first().click();
  await expect(
    page.locator(".sdl-scene-dialog .carousel-item.active img")
  ).toBeVisible();
  await expect(
    page.locator(".sdl-scene-dialog .carousel-control-next")
  ).toHaveCount(0);
  await expect(
    page.locator(".sdl-scene-dialog .carousel-control-prev")
  ).toHaveCount(0);
  await expect(
    page.locator(".sdl-scene-dialog .carousel-indicators")
  ).toHaveCount(0);
  await removeCatalogScenes(page, ["box-single"]);
});
