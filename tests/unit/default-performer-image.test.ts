import { describe, expect, it } from "vitest";
import { defaultPerformerImage } from "@/lib/default-performer-image";

describe("defaultPerformerImage", () => {
  it("is Stash's single performer placeholder", () => {
    expect(defaultPerformerImage()).toContain(
      "/plugin/stashDiscover-ravend/assets/performer.svg"
    );
  });
});
