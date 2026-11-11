import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Unit and artifact tests only. End-to-end tests live in tests/e2e and are run
 * by Playwright against a real Stash instance; they are deliberately outside
 * this config so `pnpm test` never needs a server.
 */
export default defineConfig({
  // The one substitution build.mjs makes. Tests use a fixed repository so
  // they never depend on this checkout's `origin`; the artifact test reads
  // the real bundle instead.
  define: {
    __SDR_SCHEMA_DOC__: JSON.stringify(
      "https://example.test/repo/blob/main/doc/schema.md"
    ),
  },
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
      // The plugin's own modules. Upstream's pre-rewrite bundle is not in the
      // tree any more (git history keeps it), so the percentage describes
      // current code only.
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
