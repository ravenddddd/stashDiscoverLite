import { describe, expect, it } from "vitest";
import { releasedOnlyOf, sceneFilterValues } from "@/config/list-preferences";

describe("the released filter's saved values", () => {
  it("reads the released criterion's values", () => {
    expect(
      sceneFilterValues({ sceneFilter: { released: [] } }).released
    ).toEqual([]);
    expect(
      sceneFilterValues({ sceneFilter: { released: ["released"] } }).released
    ).toEqual(["released"]);
    // The registry default is released only.
    expect(sceneFilterValues({}).released).toEqual(["released"]);
    // A value the list does not know is dropped, leaving both ends.
    expect(
      sceneFilterValues({ sceneFilter: { released: ["nope"] } }).released
    ).toEqual([]);
  });

  it("draws released only for its one value", () => {
    expect(releasedOnlyOf(["released"])).toBe(true);
    expect(releasedOnlyOf([])).toBe(false);
    expect(releasedOnlyOf(["released", "upcoming"])).toBe(false);
    expect(releasedOnlyOf(["upcoming"])).toBe(false);
  });
});
