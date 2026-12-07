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
 * Flipping scenes keeps the dialog and its scroll container alive; the body
 * must start at the top for the new scene.
 */
test("flipping scenes resets the dialog's scroll position", async ({
  page,
}) => {
  await removeCatalogScenes(page, ["box-scroll-1", "box-scroll-2"]);
  await seedCatalog(page, [
    {
      id: "box-scroll-1",
      code: "ABC-101",
      title: "First Scene",
      release_date: "2026-10-02",
      duration: 1800,
      performers: [{ id: STASH_ID, name: "Test Performer" }],
      images: ["https://example.test/a.svg"],
    },
    {
      id: "box-scroll-2",
      code: "ABC-102",
      title: "Second Scene",
      release_date: "2026-09-02",
      duration: 1800,
      performers: [{ id: STASH_ID, name: "Test Performer" }],
      images: ["https://example.test/b.svg"],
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
  // The catalog is shared, so the card is found by title, not position.
  await page
    .locator(".sdl-tab-pane .sdl-scene-card", { hasText: "First Scene" })
    .first()
    .click();
  await expect(page.locator(".sdl-scene-dialog .modal-title")).toHaveText(
    "First Scene"
  );

  // The outside arrows are rendered by React and centred on the dialog.
  await expect(page.locator(".sdl-dialog-nav-prev")).toBeVisible();
  await expect
    .poll(async () => {
      const dialog = await page
        .locator(".sdl-scene-dialog .modal-dialog")
        .boundingBox();
      const nav = await page.locator(".sdl-dialog-nav-prev").boundingBox();
      if (!dialog || !nav) return 999;
      return Math.abs(nav.y + nav.height / 2 - (dialog.y + dialog.height / 2));
    })
    .toBeLessThan(2);

  const scrollTop = await page
    .locator(".sdl-scene-dialog .modal-body")
    .evaluate((element) => {
      const body = element as HTMLElement;
      body.scrollTop = 120;
      return body.scrollTop;
    });
  expect(scrollTop).toBeGreaterThan(0);

  const dialogHeight = await page
    .locator(".sdl-scene-dialog .modal-dialog")
    .evaluate((element) => element.getBoundingClientRect().height);
  await page.evaluate(() => {
    const w = window as unknown as { __heights: number[] };
    w.__heights = [];
    const sample = () => {
      const dialog = document.querySelector(".sdl-scene-dialog .modal-dialog");
      w.__heights.push(
        dialog ? Math.round(dialog.getBoundingClientRect().height) : -1
      );
      if (w.__heights.length < 40) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });

  // A scene step is the modified arrow (8e74b18); plain ←/→ is the carousel,
  // and a one-image scene leaves it where it is.
  await page.keyboard.press("Control+ArrowRight");
  // The next row depends on what else the shared catalog holds, so the spec
  // asserts that the flip happened, not which scene it landed on.
  await expect(page.locator(".sdl-scene-dialog .modal-title")).not.toHaveText(
    "First Scene"
  );
  await expect
    .poll(() =>
      page
        .locator(".sdl-scene-dialog .modal-body")
        .evaluate((element) => (element as HTMLElement).scrollTop)
    )
    .toBe(0);

  // The sections are rebuilt on a flip; the dialog must not drop to
  // header+footer height while the new React roots mount.
  await page.waitForTimeout(800);
  const heights = await page.evaluate(
    () => (window as unknown as { __heights: number[] }).__heights
  );
  expect(Math.min(...heights)).toBeGreaterThan(dialogHeight - 80);

  await removeCatalogScenes(page, ["box-scroll-1", "box-scroll-2"]);
});
