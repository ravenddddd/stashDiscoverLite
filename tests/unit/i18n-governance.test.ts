import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import enCatalog from "../../src/messages/en-GB.jsonc";

/**
 * The rule the catalogs exist for: moved modules ask for keys, they never
 * carry text. `src/main.ts` is the last file that still carries its own
 * English, and is excluded until it moves.
 */

const SRC = path.join(process.cwd(), "src");
const EXCLUDED = new Set([path.join(SRC, "main.ts")]);
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith(".ts") && !EXCLUDED.has(full)) out.push(full);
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
});
