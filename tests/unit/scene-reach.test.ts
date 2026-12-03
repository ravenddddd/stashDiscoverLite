import { describe, expect, it } from "vitest";
import { pageReach } from "@/ui/scene-list/reach";

describe("pageReach", () => {
  it("counts the pages of a list it can answer whole", () => {
    expect(pageReach({ matched: 214, whole: true, perPage: 40 })).toEqual({
      total: 214,
      pages: 6,
      jumpPages: 6,
    });
  });

  it("keeps the page on screen drawable while the counters lag", () => {
    // Three rows on screen, no cap reached: the cap is still the reach, or
    // the page the reader is looking at would lose its pager.
    expect(pageReach({ matched: 3, cap: 200, perPage: 40 }).total).toBe(200);
  });

  it("stops where a read past the end proved the list stops", () => {
    expect(
      pageReach({ matched: 30, cap: 200, ceiling: 40, perPage: 40 }).total
    ).toBe(40);
  });

  it("jumps only the pages the matched rows answer", () => {
    const reach = pageReach({ matched: 41, cap: 200, perPage: 40 });
    expect(reach.jumpPages).toBe(2);
    expect(reach.pages).toBe(5);
  });

  it("never divides by a zero page size", () => {
    expect(pageReach({ matched: 41, whole: true, perPage: 0 }).pages).toBe(41);
  });
});
