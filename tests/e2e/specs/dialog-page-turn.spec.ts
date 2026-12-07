import { expect, test } from "@playwright/test";
import { installGraphQLRouter } from "../graphql-router";

/**
 * The dialog's page edges.
 *
 * At the last card of a page a modified arrow asks the list to turn one and
 * opens the first card of the next page. The list commits its repaint inside
 * `flushSync`, so the card is in the DOM as soon as the turn reports back —
 * this walks the whole seam in a browser: registry, turn, commit, reopen.
 */
test("the dialog turns the list's page and opens its first card", async ({
  page,
}) => {
  await installGraphQLRouter(page);
  await page.goto("/plugins/stashDiscoverLite/scenes?mode=newest");
  await expect(page.locator(".sdl-dp-page")).toBeVisible({ timeout: 20_000 });

  const cards = page.locator(".sdl-dp-page .sdl-scene-card");
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".sdl-tab-footer .sdl-pager")).toBeVisible({
    timeout: 30_000,
  });

  // The page's last card is the dialog's right edge.
  await cards.last().click();
  const title = page.locator(".sdl-scene-dialog .modal-title");
  await expect(title).toBeVisible({ timeout: 20_000 });
  const before = await title.innerText();

  await page.keyboard.press("Control+ArrowRight");

  // The list turned — the address names the next page…
  await expect(page).toHaveURL(/\/scenes\?mode=newest&.*p=2$/, {
    timeout: 20_000,
  });
  // …and the dialog opened a card from it, not the one it came from.
  await expect(title).not.toHaveText(before, { timeout: 20_000 });
});
