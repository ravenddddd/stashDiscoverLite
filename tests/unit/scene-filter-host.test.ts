import { describe, expect, it } from "vitest";
import { filterNeedsCache } from "@/ui/scene-filter/host";

describe("filterNeedsCache", () => {
  it("is false without criteria", () => {
    expect(filterNeedsCache({ criteria: [] })).toBe(false);
  });

  it("is true once a criterion is set", () => {
    expect(filterNeedsCache({ criteria: ["c1"] })).toBe(true);
  });

  it("does not count the list's own window and state", () => {
    // Every Discover scenes list carries both; they are answered while the
    // page is filled, so they must not make every list a stored-only read.
    const released = JSON.stringify({
      type: "released",
      modifier: "INCLUDES",
      value: ["released"],
    });
    const sceneState = JSON.stringify({
      type: "scene_state",
      modifier: "INCLUDES",
      value: ["normal"],
    });
    expect(filterNeedsCache({ criteria: [released, sceneState] })).toBe(false);
    const studio = JSON.stringify({
      type: "studios",
      modifier: "INCLUDES",
      value: ["st1"],
    });
    expect(filterNeedsCache({ criteria: [released, studio] })).toBe(true);
  });
});
