import { describe, expect, it } from "vitest";
import { defaultEntityImage } from "@/lib/default-image";

describe("defaultEntityImage", () => {
  it("is Stash's own placeholder for each entity", () => {
    for (const kind of ["performer", "studio", "tag"] as const) {
      expect(defaultEntityImage(kind)).toContain(
        `/plugin/stashDiscover-ravend/assets/${kind}.svg`
      );
    }
  });
});
