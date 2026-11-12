import { expect, type Page } from "@playwright/test";

/**
 * Opens a performer page by client-side navigation.
 *
 * A direct `goto("/performers/1")` is bounced back to the front page by the
 * SPA, so the page is loaded first and the route pushed onto the history. The
 * plugin watches the URL, so the tab appears a moment later.
 */
export async function openPerformer(page: Page, id: string): Promise<void> {
  await page.goto("/");
  // The nav bar is the first thing the SPA renders on every page; waiting for
  // it means the router is mounted and the history push below will be heard.
  await page.waitForSelector("nav.top-nav", { timeout: 20_000 });
  await page.waitForTimeout(1000);
  await page.evaluate((performerId) => {
    history.pushState({}, "", `/performers/${performerId}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, id);
  await expect(page.locator(".sdl-tab")).toBeVisible({ timeout: 20_000 });
}

/** Switches to the injected Discover tab. */
export async function openDiscoverTab(page: Page): Promise<void> {
  await page.locator(".sdl-nav-link").click();
  await expect(page.locator(".sdl-tab-pane")).toBeVisible();
}
