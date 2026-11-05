import { defineConfig } from "vitest/config";

/**
 * Unit and artifact tests only. End-to-end tests live in tests/e2e and are run
 * by Playwright against a real Stash instance; they are deliberately outside
 * this config so `pnpm test` never needs a server.
 */
export default defineConfig({
  test: {
    include: [
      "tests/unit/**/*.test.ts",
      "tests/dom/**/*.test.ts",
      "tests/artifacts/**/*.test.ts",
    ],
    environment: "node",
  },
});
