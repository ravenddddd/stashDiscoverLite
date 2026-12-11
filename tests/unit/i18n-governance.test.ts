import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import enCatalog from "../../src/messages/en-GB.jsonc";

/**
 * The rule the catalogs exist for: moved modules ask for keys, they never
 * carry text. `src/main.ts` is the last file that still carries its own
 * English, and is excluded from the missing-key check until it moves. The
 * scan covers components (`.tsx`) as well as modules: a key a component
 * asks for and no catalog carries would otherwise render as the bare key.
 */

const SRC = path.join(process.cwd(), "src");
const EXCLUDED = new Set([path.join(SRC, "main.ts")]);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !EXCLUDED.has(full)
    ) {
      out.push(full);
    }
  }
  return out;
}

const files = sourceFiles(SRC).map(
  (file) =>
    [
      path.relative(SRC, file).split(path.sep).join("/"),
      fs.readFileSync(file, "utf8"),
    ] as const
);

/** Every source file, components and the legacy entry included. */
function allSourceFiles(dir: string): [string, string][] {
  const out: [string, string][] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...allSourceFiles(full));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      out.push([
        path.relative(SRC, full).split(path.sep).join("/"),
        fs.readFileSync(full, "utf8"),
      ]);
    }
  }
  return out;
}

describe("message keys", () => {
  it("has an English entry for every statically used key", () => {
    const used = new Set<string>();
    for (const [, text] of files) {
      for (const match of text.matchAll(/\bt\(\s*"([^"]+)"/g)) {
        if (match[1]) used.add(match[1]);
      }
    }
    const englishKeys = new Set(Object.keys(enCatalog));
    const missing = [...used].filter((key) => !englishKeys.has(key));
    expect(missing).toEqual([]);
  });

  it("has no English entry the code never asks for", () => {
    // Keys are referenced three ways: `t("key")`, a key named in a config
    // object (`label: "dp.nav.latest"`), and a dynamic family
    // (`` t(`sdl.filter.scene.state.${value}`) ``). The reverse check reads all three, so a
    // removed feature's strings do not linger in four catalogs.
    // The tests are part of the corpus: a key they exercise is not dead.
    const source = [
      ...allSourceFiles(SRC),
      ...allSourceFiles(path.join(process.cwd(), "tests")),
    ];
    const corpus = source.map(([, text]) => text).join("\n");
    const prefixes = new Set<string>();
    // A message family's prefix ends with the dot before the interpolated
    // segment. An element id such as `id: `s${index}`` is not one: without
    // this guard a bare "s" would mark every key starting with s as used.
    const addPrefix = (prefix: string): void => {
      if (prefix.endsWith(".")) prefixes.add(prefix);
    };
    for (const [, text] of source) {
      for (const match of text.matchAll(/t\(\s*`([^`$]*)\$\{/g)) {
        addPrefix(match[1] ?? "");
      }
      for (const match of text.matchAll(/id:\s*`([^`$]*)\$\{/g)) {
        addPrefix(match[1] ?? "");
      }
    }
    // `server.*` is the backend's own registry, not a key any TS file names:
    // `tests/python/test_backend.py` checks it against PARAMS in both
    // directions, so this pass leaves it there.
    const unused = Object.keys(enCatalog).filter(
      (key) =>
        !key.startsWith("server.") &&
        !corpus.includes(`"${key}"`) &&
        ![...prefixes].some((prefix) => prefix && key.startsWith(prefix))
    );
    expect(unused).toEqual([]);
  });
});
