import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Unit and artifact tests only. End-to-end tests live in tests/e2e and are run
 * by Playwright against a real Stash instance; they are deliberately outside
 * this config so `pnpm test` never needs a server.
 */
export default defineConfig({
  resolve: {
    // Mirrors tsconfig's `paths` and build.mjs's alias.
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    // jsdom tests need a minimal PluginApi before their imports run; see the
    // file's comment. Node-environment tests are untouched.
    setupFiles: ["tests/setup-dom.ts"],
    include: [
      "tests/unit/**/*.test.ts",
      "tests/dom/**/*.test.ts",
      "tests/artifacts/**/*.test.ts",
    ],
    environment: "node",
    coverage: {
      provider: "v8",
      // Everything that has been moved out of main.ts. The legacy bundle is
      // excluded on purpose: it is upstream's code, and a percentage over it
      // would hide how much of the *moved* code is covered.
      include: [
        "src/lib/**/*.ts",
        "src/api/**/*.ts",
        "src/config/**/*.ts",
        "src/stores/**/*.ts",
        "src/data/**/*.ts",
        "src/features/**/*.ts",
      ],
      reporter: ["text"],
      // Low enough to leave room for the next migration step, high enough
      // that losing a whole module's tests fails the run.
      thresholds: {
        statements: 80,
        branches: 70,
        functions: 80,
        lines: 82,
      },
    },
  },
});
