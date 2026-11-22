// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { COLUMN_OPTIONS } from "@/features/modal/search-columns";

describe("the column layout", () => {
  it("locks only the title", () => {
    expect(
      COLUMN_OPTIONS.filter((option) => option.locked).map((o) => o.key)
    ).toEqual(["title"]);
  });
});
