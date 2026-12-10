// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { defaultPerformerSortDir } from "@/config/performer-list";
import {
  performerSeedFromSearch,
  performerSortFromSearch,
  performerSourceFromSearch,
  withPerformerModeParam,
  withPerformerSeedParam,
  withPerformerSortParams,
} from "@/features/performers/route";

describe("performerSourceFromSearch", () => {
  it("reads the three lists", () => {
    expect(performerSourceFromSearch("?mode=local")).toBe("local");
    expect(performerSourceFromSearch("?mode=co")).toBe("co");
    expect(performerSourceFromSearch("?mode=hot")).toBe("hot");
    expect(performerSourceFromSearch("?mode=cached")).toBe("cached");
  });

  it("names nothing for another mode or no parameter", () => {
    expect(performerSourceFromSearch("")).toBeNull();
    expect(performerSourceFromSearch("?mode=newest")).toBeNull();
  });
});

describe("performerSortFromSearch", () => {
  it("reads the key and the direction", () => {
    expect(performerSortFromSearch("?sort=name&dir=asc")).toEqual({
      key: "name",
      dir: "asc",
    });
    expect(performerSortFromSearch("?sort=scenes")).toEqual({
      key: "scenes",
      dir: "asc",
    });
    expect(performerSortFromSearch("?sort=newest&dir=desc")).toEqual({
      key: "newest",
      dir: "desc",
    });
    expect(performerSortFromSearch("?sort=height&dir=desc")).toEqual({
      key: "height",
      dir: "desc",
    });
    expect(performerSortFromSearch("?sort=career_start")).toEqual({
      key: "career_start",
      dir: "asc",
    });
  });

  it("reads the random sort's seed", () => {
    expect(performerSeedFromSearch("?seed=42")).toBe(42);
    expect(performerSeedFromSearch("?seed=abc")).toBeNull();
    expect(performerSeedFromSearch("")).toBeNull();
  });

  it("treats an unknown key as the natural order", () => {
    expect(performerSortFromSearch("?sort=title")).toEqual({
      key: "",
      dir: "asc",
    });
    expect(performerSortFromSearch("")).toBeNull();
  });
});

describe("the address", () => {
  it("writes the list, and removes the sort for the natural order", () => {
    expect(withPerformerModeParam("/performers", "local")).toBe(
      "/performers?mode=local"
    );
    expect(
      withPerformerSortParams("/performers?mode=local", "name", "asc")
    ).toBe("/performers?mode=local&sort=name&dir=asc");
    expect(
      withPerformerSortParams("/performers?sort=name&dir=asc", "", "asc")
    ).toBe("/performers");
    expect(withPerformerSeedParam("/performers?sort=random&dir=desc", 42)).toBe(
      "/performers?sort=random&dir=desc&seed=42"
    );
    expect(withPerformerSeedParam("/performers?seed=42", null)).toBe(
      "/performers"
    );
  });

  it("starts each key in its natural direction", () => {
    expect(defaultPerformerSortDir("name")).toBe("asc");
    expect(defaultPerformerSortDir("scenes")).toBe("desc");
    expect(defaultPerformerSortDir("newest")).toBe("desc");
    expect(defaultPerformerSortDir("")).toBe("desc");
  });
});
