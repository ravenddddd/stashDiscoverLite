import path from "node:path";
import { parse, printParseErrorCode, type ParseError } from "jsonc-parser";
import { defineConfig } from "vitest/config";

/**
 * `.jsonc` message catalogs. Vite's JSON plugin only reads strict JSON, so the
 * file is parsed here and handed over as a module; the build has the same
 * plugin for esbuild.
 */
const jsonc = {
  name: "jsonc",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    if (!id.replace(/\?.*$/, "").endsWith(".jsonc")) return null;
    const errors: ParseError[] = [];
    const value = parse(code, errors, { allowTrailingComma: true });
    if (errors.length) {
      const first = errors[0];
      throw new Error(
        `${id}: ${first ? printParseErrorCode(first.error) : "parse error"} at offset ${first?.offset ?? 0}`
      );
    }
    return { code: `export default ${JSON.stringify(value)};`, map: null };
  },
};

/**
 * Unit and artifact tests only. End-to-end tests live in tests/e2e and are run
 * by Playwright against a real Stash instance; they are deliberately outside
 * this config so `pnpm test` never needs a server.
 */
export default defineConfig({
  plugins: [jsonc],
  // The one substitution build.mjs makes. Tests use a fixed repository so
  // they never depend on this checkout's `origin`; the artifact test reads
  // the real bundle instead.
  define: {
    __SDL_SCHEMA_DOC__: JSON.stringify(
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
