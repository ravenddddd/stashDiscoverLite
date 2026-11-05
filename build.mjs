#!/usr/bin/env node
/**
 * Builds dist/, the directory that gets packaged for Stash.
 *
 * Three entries, because Stash loads them differently:
 *
 *   src/main.ts            → dist/stashDiscover-ravend.js
 *   src/styles/index.css   → dist/stashDiscover-ravend.css
 *   src/discover/index.ts  → dist/assets/discover.js
 *
 * Both scripts are esbuild's: src/main.ts is the upstream body with its IIFE
 * removed, and src/discover/index.ts is the upstream page body, moved out of
 * legacy/ so it can be split module by module. It stays a separate script
 * because Stash loads it by URL from the plugin's asset directory.
 *
 * The manifest is parsed before anything is written. It is the first file Stash
 * reads and the one whose syntax it refuses outright — a plugin whose manifest
 * does not parse does not load at all, and the failure is silent until the page
 * is reloaded.
 */
import { buildSync } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { load } from "js-yaml";

const ROOT = import.meta.dirname;
const LEGACY = path.join(ROOT, "legacy");
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");

const MANIFEST = "stashDiscover-ravend.yml";
const BUNDLE = "stashDiscover-ravend.js";
const STYLES = "stashDiscover-ravend.css";
const STYLES_SRC = path.join(SRC, "styles", "index.css");
const BACKEND = "stashDiscoverRavend.py";
const LAZY_PAGE = "discover.js";

const manifestPath = path.join(LEGACY, MANIFEST);
const manifest = load(fs.readFileSync(manifestPath, "utf8"));
if (!manifest || typeof manifest !== "object") {
  console.error(`${MANIFEST} did not parse to a mapping`);
  process.exit(1);
}
// Only the shape is checked, not a fixed number: the release workflow appends
// its own suffix, and `tools/dev-install.mjs` derives a dev version from this
// one, so pinning a literal version here would break the first release bump.
if (
  typeof manifest.version !== "string" ||
  !/^\d+\.\d+\.\d+$/.test(manifest.version)
) {
  console.error(
    `${MANIFEST}: version must look like 3.0.0 (a stable semver, no suffix), found ${manifest.version}`
  );
  process.exit(1);
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, "assets"), { recursive: true });

/** The options both scripts share. */
const common = {
  bundle: true,
  // A plain script, not a module: Stash loads plugin files with a <script> tag,
  // so a module's top-level import/export would not parse there.
  format: "iife",
  platform: "browser",
  target: "es2019",
  // Classic JSX: components import Stash's React through src/ui/react.ts, so
  // esbuild must not inject a runtime import of its own.
  jsx: "transform",
  jsxFactory: "React.createElement",
  jsxFragment: "React.Fragment",
  minify: false,
  sourcemap: false,
  logLevel: "warning",
  // `@/x` -> src/x, matching tsconfig's paths. Scoped packages (`@scope/pkg`)
  // are not affected: the alias matches `@` and `@/...` only.
  alias: { "@": SRC },
  // The same tsconfig the type-checker reads, so both agree on the target.
  tsconfig: path.join(ROOT, "tsconfig.json"),
};

buildSync({
  ...common,
  entryPoints: [path.join(SRC, "main.ts")],
  outfile: path.join(DIST, BUNDLE),
});

buildSync({
  ...common,
  entryPoints: [path.join(SRC, "discover", "index.ts")],
  outfile: path.join(DIST, "assets", LAZY_PAGE),
});

const copies = [
  [MANIFEST, MANIFEST],
  [BACKEND, BACKEND],
  // Imported by the entry point (mode: "store"); it must sit beside it.
  ["sdr_store.py", "sdr_store.py"],
];

for (const [from, to] of copies) {
  fs.copyFileSync(path.join(LEGACY, from), path.join(DIST, to));
}
// The stylesheet is ours now; legacy/ keeps the untouched upstream copy.
fs.copyFileSync(STYLES_SRC, path.join(DIST, STYLES));

const readme = path.join(ROOT, "README.md");
if (fs.existsSync(readme)) {
  fs.copyFileSync(readme, path.join(DIST, "README.md"));
}

console.log(
  `built dist/: ${BUNDLE} + assets/${LAZY_PAGE} (esbuild) + ${STYLES} + ${copies
    .map(([f]) => f)
    .join(", ")}`
);
