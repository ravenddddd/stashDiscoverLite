/**
 * The layer rules in doc/architecture.md, as a build check.
 *
 * The tables in that document are advice until something fails when they are
 * broken. This reads every TypeScript source's imports and asserts the
 * direction they may point.
 *
 * Exceptions are listed rather than tolerated: a rule may have a ledger, and
 * every entry names the file and the reason. A new violation fails; so does a
 * ledger entry that no longer matches, which keeps the list shrinking instead
 * of quietly describing a tree that has moved on.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "../../src");

/** Every module specifier a file imports, absolute or relative. */
function importsOf(file: string): string[] {
  const text = fs.readFileSync(file, "utf8");
  const found: string[] = [];
  const patterns = [
    /\bfrom\s+["']([^"']+)["']/g,
    /\bimport\s+["']([^"']+)["']/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const spec = match[1];
      if (spec) found.push(spec);
    }
  }
  return found;
}

function sources(): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name)) out.push(full);
    }
  };
  walk(SRC);
  return out;
}

/** `lib`, `api`, `data`, `config`, `stores`, `native`, `ui`, `features`, ... */
function layerOf(file: string): string {
  const rel = path.relative(SRC, file).split("\\").join("/");
  return rel.split("/")[0] ?? "";
}

/** The layer an absolute import names, or null for a relative one. */
function importedLayer(spec: string): string | null {
  if (!spec.startsWith("@/")) return null;
  return spec.slice(2).split("/")[0] ?? null;
}

interface Edge {
  file: string;
  layer: string;
  to: string;
  spec: string;
}

function absoluteEdges(): Edge[] {
  const edges: Edge[] = [];
  for (const file of sources()) {
    const layer = layerOf(file);
    for (const spec of importsOf(file)) {
      const to = importedLayer(spec);
      if (to)
        edges.push({
          file: path.relative(SRC, file).split("\\").join("/"),
          layer,
          to,
          spec,
        });
    }
  }
  return edges;
}

const EDGES = absoluteEdges();

function targets(from: string): string[] {
  return EDGES.filter((edge) => edge.layer === from).map(
    (edge) => `${edge.file} -> ${edge.spec}`
  );
}

/** Sorted, so a rename is a visible diff rather than a lost entry. */
function sorted(values: string[]): string[] {
  return [...values].sort();
}

describe("the front end's layers", () => {
  it("keeps the copies out of the plugin's features", () => {
    // A copy that reaches into feature logic stops being a copy.
    const violations = EDGES.filter(
      (edge) => edge.layer === "native" && edge.to === "features"
    ).map((edge) => `${edge.file} -> ${edge.spec}`);
    expect(sorted(violations)).toEqual([]);
  });

  it("lets the copies use only the React shim from ui/", () => {
    const violations = EDGES.filter(
      (edge) =>
        edge.layer === "native" &&
        edge.to === "ui" &&
        edge.spec !== "@/ui/react"
    ).map((edge) => `${edge.file} -> ${edge.spec}`);
    expect(violations).toEqual([]);
  });

  it("keeps ui out of the features", () => {
    expect(
      sorted(targets("ui").filter((line) => line.includes(" -> @/features")))
    ).toEqual([]);
  });

  it("keeps the middle layers away from everything above them", () => {
    const violations = EDGES.filter(
      (edge) =>
        ["api", "data", "config", "stores"].includes(edge.layer) &&
        ["features", "ui", "native"].includes(edge.to)
    ).map((edge) => `${edge.file} -> ${edge.spec}`);
    expect(violations).toEqual([]);
  });

  it("keeps lib a leaf, apart from a ledger", () => {
    // `@/constants` and the message catalogs are data, not layers.
    const allowed = new Set(["constants", "messages"]);
    const violations = EDGES.filter(
      (edge) =>
        edge.layer === "lib" && edge.to !== "lib" && !allowed.has(edge.to)
    ).map((edge) => `${edge.file} -> ${edge.spec}`);
    expect(sorted(violations)).toEqual([
      // The image cache asks the plugin operation layer for a cached file and
      // reads one setting; nineteen modules import it, so moving it is its own
      // change (doc/architecture.md's non-goals).
      "lib/image-cache.ts -> @/api/plugin-op",
      // The cache's switch: its default now comes from the registry instead of
      // the call site; the store read (`plugin-settings`) stays beside it.
      "lib/image-cache.ts -> @/config/plugin-settings",
      "lib/image-cache.ts -> @/config/settings-registry",
    ]);
  });

  it("lets a feature reach another only where the ledger says so", () => {
    // One word per pair, so the set reads like the sentence it is: this
    // surface draws that surface's part. The graph is acyclic now — the three
    // cycles this list used to hold were removed — so a new pair fails, and a
    // pair that becomes a cycle fails the eye before it fails the test.
    const pairs = new Set(
      EDGES.filter(
        (edge) =>
          edge.layer === "features" &&
          edge.to === "features" &&
          edge.spec.split("/")[2] !== edge.file.split("/")[1]
      ).map(
        (edge) => `${edge.file.split("/")[1]} -> ${edge.spec.split("/")[2]}`
      )
    );
    expect(sorted([...pairs])).toEqual([
      "discover -> entity",
      "discover -> filter",
      "discover -> dialog",
      "discover -> settings",
      "filter -> entity",
      "dialog -> entity",
      "settings -> entity",
      "tab -> entity",
      "tab -> filter",
      "tab -> dialog",
    ]);
  });
});
