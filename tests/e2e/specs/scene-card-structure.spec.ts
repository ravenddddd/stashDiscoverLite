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
 * Pins the card markup before the React rewrite.
 *
 * These are the classes Stash's own SceneCard uses and the theme picks up:
 * `.scene-card.grid-card.card > .video-section.thumbnail-section > ...
 * + .card-section`. A React version that keeps behaviour but renames or
 * re-nests one of these would pass a behavioural test and still lose styling.
 */
test("keeps Stash's native scene-card structure", async ({ page }) => {
  await removeCatalogScenes(page, ["box-2"]);
  await seedCatalog(page, [
    {
      id: "box-2",
      code: "ABC-002",
      title: "Unowned Scene",
      release_date: "2026-10-02",
      duration: 1800,
      // A studio id nothing else seeds: the card's studio row keeps no logo
      // for it, so the overlay falls back to the name (the native behaviour).
      studio: { id: "studio-card-structure", name: "Test Studio" },
      performers: [{ id: STASH_ID, name: "Test Performer" }],
      tags: [{ id: "tag-1", name: "Tag One" }],
      images: ["https://example.test/cover.jpg"],
    },
  ]);
  await replaceOwned(page, ["code:abc-001"]);
  await installGraphQLRouter(page);
  await openPerformer(page, "1");
  await openDiscoverTab(page);

  const card = page.locator(".sdl-tab-pane .sdl-scene-card");
  await expect(card).toHaveCount(1);
  await expect(card).toHaveClass(/scene-card/);
  await expect(card).toHaveClass(/grid-card/);
  await expect(card).toHaveClass(/card/);
  await expect(card).toHaveClass(/zoom-/);

  // Cover + overlays live in .video-section.thumbnail-section.
  // The fixture has no images, so the preview container is what is pinned
  // here; a real box page adds the <img> inside it.
  await expect(
    card.locator(".video-section.thumbnail-section .scene-card-preview")
  ).toHaveCount(1);
  // The cover is React-owned now: one image element, hidden if the host is
  // unreachable, but always present in the preview shell.
  await expect(card.locator(".scene-card-preview-image")).toHaveCount(1);
  await expect(card.locator(".studio-overlay")).toHaveText("Test Studio");
  await expect(
    card.locator(".scene-specs-overlay .overlay-duration")
  ).toHaveText("30:00");

  // Text block.
  await expect(
    card.locator(".card-section h5.card-section-title .TruncatedText")
  ).toHaveText("Unowned Scene");
  await expect(
    card.locator(".card-section .scene-card__details .scene-card__date")
  ).toHaveText("2026-10-02");

  // The popover badge group is part of the card, not a sibling.
  await expect(card.locator(".card-popovers")).toHaveCount(1);

  // Hovering the performer badge opens the React popover with the stored name.
  await card.locator(".performer-count button").hover();
  await expect(page.locator(".hover-popover-content")).toBeVisible();
  await expect(page.locator(".hover-popover-content")).toContainText(
    "Test Performer"
  );
  // Popper positions the panel; without the forwarded ref it would render at
  // an unusable spot.
  const box = await page.locator(".hover-popover-content").boundingBox();
  expect(box).not.toBeNull();
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);

  await removeCatalogScenes(page, ["box-2"]);
});
