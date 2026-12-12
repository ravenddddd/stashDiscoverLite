#!/usr/bin/env node
/**
 * Builds dist/, the directory that gets packaged for Stash.
 *
 * Two entries, because Stash loads them differently:
 *
 *   src/main.ts            → dist/stashDiscoverLite.js
 *   src/styles/index.css   → dist/stashDiscoverLite.css (its @imports, in order)
 *
 * The script is esbuild's. Its body came from the upstream plugin and is now
 * modules under src/ (the pre-rewrite bundle is in git history, under the paths
 * `legacy/` used to hold). The Discover page is part of the same script; it was
 * a lazily injected second bundle until 3.31.390, and the split cost more than
 * the 118 KB it saved on every page load.
 *
 * The manifest is parsed before anything is written. It is the first file Stash
 * reads and the one whose syntax it refuses outright — a plugin whose manifest
 * does not parse does not load at all, and the failure is silent until the page
 * is reloaded.
 */
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import { parse, printParseErrorCode } from "jsonc-parser";

const ROOT = import.meta.dirname;
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");
const BACKEND_DIR = "backend";
/**
 * A release build is minified; a dev install stays readable in the browser's
 * debugger. The stylesheet is not minified: its rules carry their rationale in
 * comments, and the artifact test compares dist with the partials byte for
 * byte.
 */
const MINIFY =
  process.env.SDL_MINIFY === "1" || process.argv.includes("--minify");

const MANIFEST = "stashDiscoverLite.yml";
const BUNDLE = "stashDiscoverLite.js";
const STYLES = "stashDiscoverLite.css";
const STYLES_DIR = path.join(SRC, "styles");
/**
 * The stylesheet is authored one file per surface; `index.css` names them in
 * cascade order. The build expands those `@import`s itself, rather than
 * bundling the file: esbuild replaces the source comments with its own path
 * comments, and the rationale beside most rules is part of the source. The
 * artifact test reads the same entry and checks the list against the folder.
 */
const STYLE_ORDER = [
  ...fs
    .readFileSync(path.join(STYLES_DIR, "index.css"), "utf8")
    .matchAll(/@import\s+["']\.\/([\w-]+)\.css["']/g),
].map((match) => match[1]);
const ENTRY = "stashDiscoverLite.py";

const manifestPath = path.join(ROOT, MANIFEST);
const manifestText = fs.readFileSync(manifestPath, "utf8");
const manifest = load(manifestText);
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

/**
 * `.jsonc` message catalogs: strict JSON plus comments, so a string can say
 * where it came from. esbuild's JSON loader rejects the comments, so the file
 * is parsed here and handed over as a module.
 */
const jsonc = {
  name: "jsonc",
  setup(build) {
    build.onLoad({ filter: /\.jsonc$/ }, (args) => {
      const source = fs.readFileSync(args.path, "utf8");
      const errors = [];
      const value = parse(source, errors, { allowTrailingComma: true });
      if (errors.length) {
        return {
          errors: errors.map((error) => ({
            text: `${args.path}: ${printParseErrorCode(error.error)} at offset ${error.offset}`,
          })),
        };
      }
      return {
        contents: `export default ${JSON.stringify(value)};`,
        loader: "js",
      };
    });
  },
};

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
  minify: MINIFY,
  sourcemap: false,
  logLevel: "warning",
  // `@/x` -> src/x, matching tsconfig's paths. Scoped packages (`@scope/pkg`)
  // are not affected: the alias matches `@` and `@/...` only.
  // `react` resolves to the PluginApi shim: the bundle must never carry its
  // own React, and libraries (zustand) import React by name.
  // `react` and `react-dom` both resolve to the host's instances: a bundled
  // copy of either talks to the wrong counterpart (a second react-dom reads
  // its own react, which is this bundle's shim, and dies at load).
  // `react-datepicker` resolves to its ESM build, not the package's `browser`
  // field (a UMD bundle). esbuild binds a UMD default import to the whole
  // exports object, which React rejects as an invalid element type; the ESM
  // file has a real default export.
  alias: {
    "@": SRC,
    react: path.join(SRC, "ui", "react.ts"),
    "react-dom": path.join(SRC, "ui", "react-dom.ts"),
    "react-datepicker": path.join(
      ROOT,
      "node_modules",
      "react-datepicker",
      "dist",
      "es",
      "index.js"
    ),
  },
  // The same tsconfig the type-checker reads, so both agree on the target.
  tsconfig: path.join(ROOT, "tsconfig.json"),
  plugins: [jsonc],
};

await build({
  ...common,
  entryPoints: [path.join(SRC, "main.ts")],
  outfile: path.join(DIST, BUNDLE),
});

/**
 * Copy the Python package next to the entry point.
 *
 * Only `.py` files: a `__pycache__` left by a local run would otherwise ship
 * bytecode built for this machine's Python version.
 */
function copyPackage(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name === "__pycache__") continue;
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copyPackage(source, target);
    else if (entry.name.endsWith(".py")) fs.copyFileSync(source, target);
  }
}

copyPackage(path.join(ROOT, BACKEND_DIR), path.join(DIST, BACKEND_DIR));
// The shipped manifest keeps the file's own text — comments, key order, url.
fs.writeFileSync(path.join(DIST, MANIFEST), manifestText);
// The entry point imports the package above, so the two must ship together.
fs.copyFileSync(path.join(ROOT, ENTRY), path.join(DIST, ENTRY));
// The settings page's calendar is react-datepicker's own input; the library's
// stylesheet is not loaded on every Stash route, so the plugin ships it the
// way it ships its own (a verbatim copy of the installed version).
fs.copyFileSync(
  path.join(
    ROOT,
    "node_modules",
    "react-datepicker",
    "dist",
    "react-datepicker.css"
  ),
  path.join(DIST, "react-datepicker.css")
);
// The stylesheet is ours, and authored as one file per surface: concatenate
// the partials in `index.css`'s order into the one file `ui.css` names.
fs.writeFileSync(
  path.join(DIST, STYLES),
  STYLE_ORDER.map((name) =>
    fs.readFileSync(path.join(STYLES_DIR, name + ".css"), "utf8")
  ).join("\n")
);
// The settings registry ships beside `backend/`, where the Python loader looks
// for it and the bundle's import already resolved it at build time.
fs.copyFileSync(
  path.join(ROOT, "src", "config", "settings.json"),
  path.join(DIST, "settings.json")
);

/**
 * Static assets (the performer placeholders copied from Stash). They live on
 * `assets/`, the only directory the manifest serves publicly, so the card can
 * reference them as `/plugin/<id>/assets/performer/...`.
 */
function copyAssets(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copyAssets(source, target);
    else fs.copyFileSync(source, target);
  }
}
const ASSETS = path.join(ROOT, "assets");
if (fs.existsSync(ASSETS)) {
  copyAssets(ASSETS, path.join(DIST, "assets"));
}

/**
 * Media scraper rules: authored as YAML, compiled to JSON. The backend reads
 * only the JSON, so it needs no YAML library at runtime. The source YAML is
 * not shipped.
 */
const SCRAPERS = path.join(ROOT, "scrapers");
const SCRAPERS_OUT = path.join(DIST, "assets", "scrapers");
if (fs.existsSync(SCRAPERS)) {
  // Start clean so a deleted rule does not leave its compiled file behind.
  fs.rmSync(SCRAPERS_OUT, { recursive: true, force: true });
  fs.mkdirSync(SCRAPERS_OUT, { recursive: true });
  for (const name of fs.readdirSync(SCRAPERS)) {
    if (!name.endsWith(".yml")) continue;
    const rule = load(fs.readFileSync(path.join(SCRAPERS, name), "utf8"));
    fs.writeFileSync(
      path.join(SCRAPERS_OUT, name.replace(/\.yml$/, ".json")),
      JSON.stringify(rule, null, 2)
    );
  }
}

const readme = path.join(ROOT, "README.md");
if (fs.existsSync(readme)) {
  fs.copyFileSync(readme, path.join(DIST, "README.md"));
}

// The package is what a reader receives, so the licences travel with it: the
// README points at them, and the AGPL/MIT terms apply to the copy in hand.
for (const name of ["LICENSE", "NOTICE"]) {
  const file = path.join(ROOT, name);
  if (fs.existsSync(file)) fs.copyFileSync(file, path.join(DIST, name));
}
const licenses = path.join(ROOT, "LICENSES");
if (fs.existsSync(licenses)) {
  fs.cpSync(licenses, path.join(DIST, "LICENSES"), { recursive: true });
}

console.log(
  `built dist/: ${BUNDLE} (esbuild${MINIFY ? ", minified" : ""}) + ${STYLES} + ${MANIFEST} + ${ENTRY} + ${BACKEND_DIR}/`
);
