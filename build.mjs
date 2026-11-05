#!/usr/bin/env node
/**
 * Builds dist/, the directory that gets packaged for Stash.
 *
 * Stage 1 of the refactor: the plugin is still the upstream 2.6.13 source with
 * the ID and every prefix renamed, so this script's whole job is to lay those
 * files out the way Stash expects them. Once the TypeScript modules land, the
 * two bundle outputs replace the copies below and this file gains the esbuild
 * calls; the layout it produces stays the same.
 *
 * The manifest is parsed before anything is written. It is the first file Stash
 * reads and the one whose syntax it refuses outright — a plugin whose manifest
 * does not parse does not load at all, and the failure is silent until the page
 * is reloaded.
 */
import fs from "node:fs";
import path from "node:path";
import { load } from "js-yaml";

const ROOT = import.meta.dirname;
const LEGACY = path.join(ROOT, "legacy");
const DIST = path.join(ROOT, "dist");

const MANIFEST = "stashDiscover-ravend.yml";
const BUNDLE = "stashDiscover-ravend.js";
const STYLES = "stashDiscover-ravend.css";
const BACKEND = "stashDiscoverRavend.py";
const LAZY_PAGE = "discover.js";

const manifestPath = path.join(LEGACY, MANIFEST);
const manifest = load(fs.readFileSync(manifestPath, "utf8"));
if (!manifest || typeof manifest !== "object") {
  console.error(`${MANIFEST} did not parse to a mapping`);
  process.exit(1);
}
if (manifest.version !== "3.0.0") {
  console.error(
    `${MANIFEST}: expected version 3.0.0, found ${manifest.version}`
  );
  process.exit(1);
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, "assets"), { recursive: true });

const copies = [
  [MANIFEST, MANIFEST],
  [BUNDLE, BUNDLE],
  [STYLES, STYLES],
  [BACKEND, BACKEND],
  // The lazy page bundle is fetched from /plugin/<id>/assets/discover.js, and
  // the manifest maps only assets/ — so it has to live there, not beside the
  // manifest.
  [LAZY_PAGE, path.join("assets", LAZY_PAGE)],
];

for (const [from, to] of copies) {
  fs.copyFileSync(path.join(LEGACY, from), path.join(DIST, to));
}

const readme = path.join(ROOT, "README.md");
if (fs.existsSync(readme)) {
  fs.copyFileSync(readme, path.join(DIST, "README.md"));
}

console.log(
  `built dist/ from legacy/: ${copies.map(([from]) => from).join(", ")}`
);
