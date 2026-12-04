import { describe, expect, it } from "vitest";
import { filterNeedsCache } from "@/features/filter/host";

describe("filterNeedsCache", () => {
  it("is false without criteria", () => {
    expect(filterNeedsCache({ criteria: [] })).toBe(false);
  });

  it("is true once a criterion is set", () => {
    expect(filterNeedsCache({ criteria: ["c1"] })).toBe(true);
  });

  it("ignores the cleared marker", () => {
    // A bare `c=` says the list was cleared; it is not a criterion, so it
    // must not turn the list into a stored-rows read.
    expect(filterNeedsCache({ criteria: [""] })).toBe(false);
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

  it("answers the missing-only library half from the source", () => {
    // The source page can skip owned rows while it fills; asking for owned
    // rows is a local question and reads the store.
    const library = (values: string[]): string =>
      JSON.stringify({
        type: "library",
        modifier: "INCLUDES",
        value: values,
      });
    expect(filterNeedsCache({ criteria: [library(["missing"])] })).toBe(false);
    expect(filterNeedsCache({ criteria: [library(["owned"])] })).toBe(true);
    expect(
      filterNeedsCache({ criteria: [library(["missing", "owned"])] })
    ).toBe(true);
  });
});
