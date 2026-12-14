#!/usr/bin/env node
/**
 * Generates `src/messages/native/<locale>.jsonc` from Stash's own catalogs.
 *
 * The plugin borrows Stash's vocabulary — action words, entity and gender
 * names, detail labels — and carries it as `native.` keys so the whole
 * interface follows the plugin's language. The words are copied from Stash
 * rather than fetched at run time: the locale files ship as lazy chunks, so
 * the browser cannot ask the host for another language.
 *
 * The keys are the hand-maintained list in `src/messages/native/keys.jsonc`;
 * this script is deliberately dumb — it validates the list against Stash and
 * writes one file per language, so a broken scan cannot produce a broken
 * catalog. The governance test is what checks the list against the source.
 *
 * Usage:
 *
 *   pnpm i18n:native [--stash <path> | --ref <tag|sha>] [--check]
 *
 * Source: `--stash <path>` (or `$STASH_SRC`) reads a Stash checkout; without
 * it the four files are fetched from GitHub at `--ref`, which defaults to
 * Stash's `develop` branch — the newest wording, so no revision constant has
 * to be maintained. A key Stash no longer carries fails the run, which is the
 * signal to update `keys.jsonc` and the code; pass a tag or commit to pin a
 * run. The fetch shells out to `curl` so an `HTTPS_PROXY` is honoured. A
 * language Stash has no file for falls back to en-GB, as Stash itself does.
 *
 * `--check` reports what would change and exits non-zero; the test chain does
 * not run it, because neither the checkout nor the network is part of it.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const CHECK = args.includes("--check");
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};

const checkoutArg = option("--stash", process.env.STASH_SRC ?? "");
const refArg = option("--ref", "");

const source = checkoutArg
  ? { kind: "checkout", dir: path.resolve(checkoutArg) }
  : { kind: "github", ref: refArg || "develop" };

const outDir = path.join(ROOT, "src/messages/native");
const keysFile = path.join(outDir, "keys.jsonc");
const HEADER =
  "// Generated from Stash's locale files by tools/sync-native.mjs. Do not edit.";

/** The language list is the hand-written catalogs'; `keys.jsonc` is the list. */
const locales = readdirSync(path.join(ROOT, "src/messages"))
  .filter((file) => file.endsWith(".jsonc"))
  .sort()
  .map((file) => file.replace(/\.jsonc$/, ""));

/** The hand-maintained ids, validated as `native.<id>` keys repeating itself. */
function readKeyIds() {
  const text = readFileSync(keysFile, "utf8");
  const ids = [];
  for (const match of text.matchAll(
    /^[ \t]*"((?:[^"\\]|\\.)+)"[ \t]*:[ \t]*"((?:[^"\\]|\\.)*)",?[ \t]*$/gm
  )) {
    const key = match[1];
    if (match[2] !== key) {
      throw new Error(
        `${keysFile}: ${key} must repeat its own key as the value`
      );
    }
    if (!key.startsWith("native.")) {
      throw new Error(`${keysFile}: ${key} is not a native key`);
    }
    ids.push(key.slice("native.".length));
  }
  if (!ids.length) throw new Error(`${keysFile}: no keys`);
  return ids.sort();
}

/** A Stash locale file, flattened to dotted keys. */
function flatten(value, prefix = "", out = {}) {
  for (const [key, entry] of Object.entries(value)) {
    const full = `${prefix}${key}`;
    if (entry && typeof entry === "object") flatten(entry, `${full}.`, out);
    else out[full] = String(entry);
  }
  return out;
}

/** The locale's words, or null when Stash has no file for that language. */
function readLocale(locale) {
  if (source.kind === "checkout") {
    const file = path.join(source.dir, "ui/v2.5/src/locales", `${locale}.json`);
    if (!existsSync(file)) return null;
    return flatten(JSON.parse(readFileSync(file, "utf8")));
  }
  const url = `https://raw.githubusercontent.com/stashapp/stash/${source.ref}/ui/v2.5/src/locales/${locale}.json`;
  try {
    const body = execFileSync("curl", ["-fsSL", url], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    return flatten(JSON.parse(body));
  } catch {
    if (locale === "en-GB") {
      console.error(
        `sync-native: could not fetch ${url} — check the ref and HTTPS_PROXY`
      );
      process.exit(1);
    }
    return null;
  }
}

const sourceLocale = readLocale("en-GB");
if (!sourceLocale) {
  console.error(
    source.kind === "checkout"
      ? `sync-native: ${path.join(source.dir, "ui/v2.5/src/locales")}/en-GB.json is missing`
      : "sync-native: GitHub returned no en-GB locale"
  );
  process.exit(1);
}

const used = readKeyIds();
const missing = used.filter((id) => !sourceLocale[id]);
if (missing.length) {
  console.error(
    `sync-native: Stash has no en-GB message for ${missing.join(", ")} — the key is likely stale`
  );
  process.exit(1);
}

/** The file's content: the header, then one `native.` key per line, sorted. */
function contentOf(table) {
  const lines = used.map(
    (id) =>
      `  ${JSON.stringify(`native.${id}`)}: ${JSON.stringify(table[id] ?? sourceLocale[id])}`
  );
  return `${HEADER}\n{\n${lines.join(",\n")}\n}\n`;
}

let changed = 0;
for (const locale of locales) {
  const table = readLocale(locale);
  if (!table) {
    console.warn(`sync-native: Stash has no ${locale} locale; copying en-GB`);
  }
  const wanted = contentOf(table ?? {});
  const file = path.join(outDir, `${locale}.jsonc`);
  const current = existsSync(file) ? readFileSync(file, "utf8") : null;
  if (current === wanted) continue;
  changed += 1;
  if (CHECK) {
    console.error(`${file}: out of date`);
  } else {
    writeFileSync(file, wanted);
    console.log(`${file}: ${used.length} entries`);
  }
}

if (CHECK) {
  if (changed) process.exit(1);
} else if (!changed) {
  console.log(`sync-native: ${locales.length} catalogs already current`);
}

if (source.kind === "checkout") {
  try {
    const revision = execFileSync(
      "git",
      ["-C", source.dir, "rev-parse", "--short", "HEAD"],
      { encoding: "utf8" }
    ).trim();
    console.log(`sync-native: Stash checkout at ${revision}`);
  } catch {
    // Not a checkout; the words are still valid.
  }
} else {
  console.log(`sync-native: Stash ${source.ref} from GitHub`);
}
