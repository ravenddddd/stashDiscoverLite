/**
 * The splitter that took the settings page apart.
 *
 * It exists because hand-splitting a 1,100-line .tsx goes wrong at exactly
 * three places: a type declaration has no body to brace-count, a JSDoc block
 * belongs to the declaration under it, and a brace inside a string is not a
 * brace. The cases below are those three.
 */
import { describe, expect, it } from "vitest";
// @ts-expect-error -- a plain ESM tool, untyped on purpose
import { extract, listDeclarations } from "../../tools/split-module.mjs";

const SOURCE = `/** Header comment. */
import { a } from "./a";

/** One. */
export function one() {
  return "}";
}

export interface Two {
  value: string;
}

export const three = () => {
  // a closing brace in a comment: }
  return \`{\${1}}\`;
};
`;

describe("listing declarations", () => {
  it("finds functions, interfaces and consts, with their own ranges", () => {
    const names = listDeclarations(SOURCE).map((d: { name: string }) => d.name);
    expect(names).toEqual(["one", "Two", "three"]);
  });

  it("does not end a declaration on a brace inside a string or comment", () => {
    const three = listDeclarations(SOURCE).find(
      (d: { name: string }) => d.name === "three"
    );
    expect(SOURCE.slice(three.start, three.end).trimEnd().endsWith("};")).toBe(
      true
    );
  });
});

describe("extracting declarations", () => {
  it("keeps the header and the requested declarations only", () => {
    const text = extract(SOURCE, ["Two"]);
    expect(text).toContain("import { a }");
    expect(text).toContain("export interface Two");
    expect(text).not.toContain("function one");
    expect(text).not.toContain("const three");
  });
});
