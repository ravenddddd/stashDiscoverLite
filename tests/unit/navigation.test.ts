import { describe, expect, it } from "vitest";
import { performerScenesUrl } from "@/native/utils/navigation";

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

  it("escapes reserved characters native escapes", () => {
    const url = performerScenesUrl("p1", "A & B");
    expect(url).not.toContain("&B");
    expect(url).toContain("%26");
  });
});
