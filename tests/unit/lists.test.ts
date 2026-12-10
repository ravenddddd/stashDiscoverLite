import { describe, expect, it } from "vitest";
import { moveItem, uniqueIds } from "@/lib/lists";

const LIST = ["a", "b", "c", "d"];

describe("moveItem", () => {
  it("moves one entry and keeps the rest in order", () => {
    expect(moveItem(LIST, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(LIST, 3, 1)).toEqual(["a", "d", "b", "c"]);
  });

  it("returns an unchanged copy for a no-op or an out-of-range move", () => {
    expect(moveItem(LIST, 1, 1)).toEqual(LIST);
    expect(moveItem(LIST, -1, 2)).toEqual(LIST);
    expect(moveItem(LIST, 0, 4)).toEqual(LIST);
    expect(moveItem([], 0, 1)).toEqual([]);
  });

  it("never touches the list it was given", () => {
    const source = ["a", "b"];
    const moved = moveItem(source, 0, 1);
    expect(source).toEqual(["a", "b"]);
    expect(moved).not.toBe(source);
  });
});

describe("uniqueIds", () => {
  it("trims, drops empties and de-duplicates", () => {
    expect(uniqueIds([" a ", "a", "", null, undefined, "b"])).toEqual([
      "a",
      "b",
    ]);
  });

  it("sorts only when asked", () => {
    expect(uniqueIds(["b", "a"])).toEqual(["b", "a"]);
    expect(uniqueIds(["b", "a"], { sorted: true })).toEqual(["a", "b"]);
  });
});
