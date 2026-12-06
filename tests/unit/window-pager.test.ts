/**
 * The pager's numbers from one read's window: the only place that divides by
 * the page size.
 */
import { describe, expect, it } from "vitest";
import { pagerFromWindow } from "@/ui/scene-list/window-pager";

describe("pagerFromWindow", () => {
  it("draws the reach and the matched rows as pages", () => {
    expect(pagerFromWindow({ matched: 97, reach: 200 }, 40)).toEqual({
      total: 200,
      pages: 5,
      jumpPages: 3,
    });
  });

  it("caps the reach at the boundary a read past the end taught", () => {
    expect(pagerFromWindow({ matched: 30, reach: 210 }, 40, 180)).toEqual({
      total: 180,
      pages: 5,
      jumpPages: 1,
    });
  });

  it("never falls below one page", () => {
    expect(pagerFromWindow({ matched: 0, reach: 0 }, 40)).toEqual({
      total: 0,
      pages: 1,
      jumpPages: 1,
    });
  });

  it("treats a missing or bad page size as one", () => {
    const pager = pagerFromWindow({ matched: 3, reach: 3 }, 0);
    expect(pager.pages).toBe(3);
    expect(pager.jumpPages).toBe(3);
  });

  it("draws nothing for a read that answered no window", () => {
    expect(pagerFromWindow(undefined, 40)).toEqual({
      total: 0,
      pages: 1,
      jumpPages: 1,
    });
  });

  it("keeps a fractional or negative count off the numbers", () => {
    expect(pagerFromWindow({ matched: -4, reach: 6.9 }, 40)).toEqual({
      total: 6,
      pages: 1,
      jumpPages: 1,
    });
  });
});
