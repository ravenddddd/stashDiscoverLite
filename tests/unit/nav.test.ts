import { describe, expect, it } from "vitest";
import {
  performerScenesUrl,
  performerUrl,
  tagScenesUrl,
} from "../../src/native/nav";

describe("native navigation URLs", () => {
  it("builds the performer scenes filter", () => {
    const url = performerScenesUrl("p1", "A");
    expect(url.startsWith("/scenes?c=")).toBe(true);

    const encoded = url.slice("/scenes?c=".length);
    const criterion = JSON.parse(decodeURIComponent(encoded)) as {
      type: string;
      modifier: string;
      value: { items: Array<{ id: string; label: string }>; excluded: [] };
    };
    expect(criterion).toEqual({
      type: "performers",
      modifier: "INCLUDES_ALL",
      value: { items: [{ id: "p1", label: "A" }], excluded: [] },
    });
  });

  it("builds the tag scenes filter with depth", () => {
    const url = tagScenesUrl("t1", "Tag");
    const encoded = url.slice("/scenes?c=".length);
    expect(JSON.parse(decodeURIComponent(encoded))).toEqual({
      type: "tags",
      modifier: "INCLUDES_ALL",
      value: { items: [{ id: "t1", label: "Tag" }], excluded: [], depth: 0 },
    });
  });

  it("escapes reserved characters native escapes", () => {
    const url = performerScenesUrl("p1", "A & B");
    expect(url).not.toContain("&B");
    expect(url).toContain("%26");
  });

  it("links a performer page", () => {
    expect(performerUrl("p1")).toBe("/performers/p1");
  });
});
