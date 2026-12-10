import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

// Playwright's loader wants an import attribute for JSON, so read it the plain
// way: the version is the source of truth and a bump must not need a test edit.
const { version } = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
) as { version: string };

/**
 * The one question this harness still asks: does Stash load the plugin at all?
 *
 * Behaviour is covered by the unit and Python suites, and checked by hand on
 * an instance; this is a read-only shell that fails when the bundle does not
 * reach the page.
 */

test("the main bundle loads and reports its version", async ({ page }) => {
  await page.goto("/");
  await expect
    .poll(
      async () =>
        page.evaluate(
          () => document.documentElement.dataset.sdlVersion ?? null
        ),
      { timeout: 20_000 }
    )
    .toBe(version);
});
