import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

// Playwright's loader wants an import attribute for JSON, so read it the plain
// way: the version is the source of truth and a bump must not need a test edit.
const { version } = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
) as { version: string };

/**
 * Read-only smoke tests. They answer one question the unit tests cannot: does
 * Stash load this plugin at all? Nothing here writes to the library — the save
 * and ignore flows are exercised in the DOM tests against stubs.
 */

test("the main bundle loads and reports its version", async ({ page }) => {
  await page.goto("/");
  await expect
    .poll(
      async () =>
        page.evaluate(
          () => document.documentElement.dataset.sdrVersion ?? null
        ),
      { timeout: 20_000 }
    )
    .toBe(version);
});

test("the plugin registers its nav entry", async ({ page }) => {
  await page.goto("/");
  // Whether the entry shows is Stash's own menu-items setting. These specs run
  // against a test instance where it is ticked.
  await expect(page.locator(".sdr-nav-item")).toBeVisible({ timeout: 20_000 });
});

test("the discover page renders its overview", async ({ page }) => {
  await page.goto("/plugins/stashDiscoverLite");
  await expect(page.locator(".sdr-dp-page")).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByText("总览").or(page.getByText("Overview"))
  ).toBeVisible();
});

test("the plugin is listed in settings", async ({ page }) => {
  await page.goto("/settings?tab=plugins");
  // The plugin's own card, not the collapsed "Plugins" group heading — the
  // bare name matches that heading first and it is taller than the viewport
  // is deep.
  await expect(page.getByText(/stashDiscover-ravend \(\d/)).toBeVisible({
    timeout: 20_000,
  });
});

test("the Discover settings page draws its sections", async ({ page }) => {
  await page.goto("/plugins/stashDiscoverLite/settings");
  // The settings are the page's own sections. The downloader's automatic
  // check runs only after a manual test arms it (see
  // `features/settings/connection-status`); the other integrations keep their
  // automatic check.
  await expect(
    page.locator(".sdr-dp-page .setting-section").first()
  ).toBeVisible({ timeout: 20_000 });
});
