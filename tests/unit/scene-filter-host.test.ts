import { describe, expect, it } from "vitest";
import { filterNeedsCache } from "@/ui/scene-filter/host";

describe("filterNeedsCache", () => {
  it("is false without criteria", () => {
    expect(filterNeedsCache({ criteria: [] })).toBe(false);
  });

  it("is true once a criterion is set", () => {
    expect(filterNeedsCache({ criteria: ["c1"] })).toBe(true);
  });
});
