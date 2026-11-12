// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { moveRule } from "@/config/scraper-chain";

describe("moveRule", () => {
  const rules = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("moves an entry, keeping the rest in order", () => {
    expect(moveRule(rules, 0, 2).map((rule) => rule.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
    expect(moveRule(rules, 2, 0).map((rule) => rule.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  it("returns a copy for a no-op or an out-of-range move", () => {
    expect(moveRule(rules, 1, 1).map((rule) => rule.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(moveRule(rules, 0, 9).map((rule) => rule.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(moveRule(rules, 0, 1)).not.toBe(rules);
  });
});
