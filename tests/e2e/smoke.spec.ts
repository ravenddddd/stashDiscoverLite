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
    .poll(async () => page.evaluate(() => window.SDR?.version), {
      timeout: 20_000,
    })
    .toBe(version);
});

test("the plugin registers its nav entry", async ({ page }) => {
  await page.goto("/");

  // The nav entry is intentionally absent when the "Discover page" master
  // switch is off, and that switch is a persisted plugin setting. A shared
  // test instance may have it either way, so ask before asserting.
  const enabled = await page.evaluate(async () => {
    const response = await fetch("/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "query{configuration{plugins}}" }),
    });
    const body = (await response.json()) as {
      data?: { configuration?: { plugins?: Record<string, unknown> } };
    };
    const settings = (body.data?.configuration?.plugins?.[
      "stashDiscover-ravend"
    ] ?? {}) as { enableDiscoverPage?: unknown };
    return settings.enableDiscoverPage !== false;
  });
  test.skip(!enabled, "the Discover page switch is off on this instance");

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
  await expect(page.getByText("stashDiscover-ravend").first()).toBeVisible({
    timeout: 20_000,
  });
});

test("the Discover settings page draws the connection test", async ({
  page,
}) => {
  await page.goto("/plugins/stashDiscoverLite/settings");
  await expect(
    page.locator(".sdr-dp-test-result, .sdr-dp-test-error").first()
  ).toBeVisible({
    timeout: 20_000,
  });
});
