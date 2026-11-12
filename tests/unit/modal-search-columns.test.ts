// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  COLUMN_OPTIONS,
  loadHiddenColumns,
  saveHiddenColumns,
} from "@/features/modal/search-columns";

afterEach(() => localStorage.clear());

describe("the column layout", () => {
  it("starts with every column visible", () => {
    expect(loadHiddenColumns()).toEqual([]);
  });

  it("round-trips the hideable keys", () => {
    saveHiddenColumns(["size", "leechers", "age"]);
    expect(loadHiddenColumns()).toEqual(["size", "leechers", "age"]);
  });

  it("never loads the locked title or unknown keys", () => {
    localStorage.setItem(
      "SDL:search:columns",
      JSON.stringify(["title", "size", "nope"])
    );
    expect(loadHiddenColumns()).toEqual(["size"]);
  });

  it("ignores broken storage", () => {
    localStorage.setItem("SDL:search:columns", "{not json");
    expect(loadHiddenColumns()).toEqual([]);
    localStorage.setItem("SDL:search:columns", JSON.stringify({ size: true }));
    expect(loadHiddenColumns()).toEqual([]);
  });

  it("locks only the title", () => {
    expect(
      COLUMN_OPTIONS.filter((option) => option.locked).map((o) => o.key)
    ).toEqual(["title"]);
  });
});
