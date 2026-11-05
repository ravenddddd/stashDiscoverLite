import fs from "node:fs";
import { defineConfig } from "@playwright/test";

/**
 * End-to-end configuration.
 *
 * These tests need a real Stash with this plugin installed; they are not part
 * of `pnpm test` and the publishing workflow never runs them. Authentication,
 * when the instance has a password, is its API key sent as Stash's `ApiKey`
 * header: the SPA shell loads anonymously, and every GraphQL request the page
 * makes inherits the header. An instance with no password needs none of that.
 *
 * `.env` is read here rather than through a dependency — it is four lines, and
 * the file holds a token that must never be committed.
 */
function loadDotEnv() {
  if (!fs.existsSync(".env")) return;
  for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    const key = match?.[1];
    if (!key || process.env[key] !== undefined) continue;
    process.env[key] = (match?.[2] ?? "").replace(/^["']|["']$/g, "");
  }
}

loadDotEnv();

// Optional: an instance with no password accepts requests without it. When it
// is set, every request carries it — the SPA shell is public, but the GraphQL
// calls it makes are not.
const apiKey = process.env.STASH_API_KEY ?? "";

// No default address on purpose: where a Stash runs is the reader's business,
// not something to hard-code into a checked-in config.
const baseURL = process.env.STASH_URL ?? "";
if (!baseURL) {
  throw new Error(
    "STASH_URL is not set — copy .env.example to .env and fill it in"
  );
}

export default defineConfig({
  testDir: "tests/e2e",
  // The tab reads the shadow catalog, which is one SQLite database on the
  // instance. Parallel specs would seed and clear it under each other, so the
  // suite runs one file at a time.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    headless: true,
    // The system Edge, so no browser download is needed. Change this (or pass
    // --project) on a machine that does not have it.
    channel: "msedge",
    viewport: { width: 1440, height: 900 },
    // Omitted entirely without a key: an empty header is not "no
    // authentication", it is a header saying the key is empty.
    ...(apiKey ? { extraHTTPHeaders: { ApiKey: apiKey } } : {}),
  },
});
