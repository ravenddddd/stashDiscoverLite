import fs from "node:fs";
import { defineConfig } from "@playwright/test";

/**
 * End-to-end configuration.
 *
 * These tests need a real Stash with this plugin installed; they are not part
 * of `pnpm test` and the publishing workflow never runs them. Authentication is
 * the instance's API key sent as Stash's `ApiKey` header: the SPA shell loads
 * anonymously, and every GraphQL request the page makes inherits the header.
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

const apiKey = process.env.STASH_API_KEY ?? "";
if (!apiKey) {
  // Without it every GraphQL request answers 401 and the page renders empty,
  // which reads like a plugin failure. Say what is missing instead.
  throw new Error(
    "STASH_API_KEY is not set — copy .env.example to .env and fill it in"
  );
}

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.STASH_URL ?? "http://stash.local:9997",
    headless: true,
    // The system Edge, so no browser download is needed. Change this (or pass
    // --project) on a machine that does not have it.
    channel: "msedge",
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: apiKey ? { ApiKey: apiKey } : {},
  },
});
