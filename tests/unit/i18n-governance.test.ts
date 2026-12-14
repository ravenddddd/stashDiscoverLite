import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CATALOGS } from "../../src/messages";
import { sortOptions } from "@/config/sort";
import { PerformerListFilterOptions } from "@/features/filter/performers/model";
import {
  FilmListFilterOptions,
  SceneListFilterOptions,
} from "@/native/models/list-filter/scenes";

/**
 * The rule the catalogs exist for: modules ask for keys, they never carry
 * text. The scan covers components (`.tsx`) as well as modules: a key a
 * component asks for and no catalog carries would otherwise render as the
 * bare key.
 */

const SRC = path.join(process.cwd(), "src");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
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

/** Every source file, components included. */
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

/** The English catalog, with the generated native layer merged in. */
const enCatalog = CATALOGS["en-GB"];

/** The hand-maintained ids, as the generator reads them. */
const keyEntries = [
  ...fs
    .readFileSync(path.join(SRC, "messages/native/keys.jsonc"), "utf8")
    .matchAll(/^\s*"((?:[^"\\]|\\.)+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm),
].map((match) => ({ key: match[1] ?? "", value: match[2] ?? "" }));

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

  it("keeps the native key list as key-repeats-key lines", () => {
    expect(keyEntries.length).toBeGreaterThan(0);
    const bad = keyEntries
      .filter((entry) => entry.value !== entry.key)
      .map((entry) => entry.key);
    expect(bad).toEqual([]);
    const foreign = keyEntries
      .filter((entry) => !entry.key.startsWith("native."))
      .map((entry) => entry.key);
    expect(foreign).toEqual([]);
  });

  it("generates exactly the keys the list names", () => {
    const listed = new Set(keyEntries.map((entry) => entry.key));
    const generated = new Set(
      Object.keys(enCatalog).filter((key) => key.startsWith("native."))
    );
    expect([...generated].sort()).toEqual([...listed].sort());
  });

  it("resolves every message id a table produces", () => {
    // The sort menu and the filter dialog build their ids at run time; the
    // static scan cannot see them, so the tables that produce them are walked
    // instead.
    const ids = new Set<string>();
    for (const view of ["scenes", "trending", "search"]) {
      for (const option of sortOptions(view)) {
        if (option.messageID) ids.add(option.messageID);
      }
    }
    for (const options of [
      SceneListFilterOptions,
      FilmListFilterOptions,
      PerformerListFilterOptions,
    ]) {
      for (const option of options.criterionOptions) ids.add(option.messageID);
    }
    const keys = new Set(Object.keys(enCatalog));
    const missing = [...ids].filter(
      (id) => !keys.has(id) && !keys.has(`native.${id}`)
    );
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
    // directions, so this pass leaves it there. `native.*` is governed by the
    // two tests above: a copied component names the id without the prefix, so
    // a corpus search cannot tell a used entry from a dead one.
    const unused = Object.keys(enCatalog).filter(
      (key) =>
        !key.startsWith("server.") &&
        !key.startsWith("native.") &&
        !corpus.includes(`"${key}"`) &&
        ![...prefixes].some((prefix) => prefix && key.startsWith(prefix))
    );
    expect(unused).toEqual([]);
  });
});
