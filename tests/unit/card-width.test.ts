// @vitest-environment jsdom
/**
 * The card width is native Stash's own math, so its numbers are pinned here:
 * a port that drifts would lay every grid out differently from Stash's.
 */
import { describe, expect, it, vi } from "vitest";
import {
  calculateCardWidth,
  isMobileScreen,
  PERFORMER_ZOOM_WIDTHS,
  SCENE_ZOOM_WIDTHS,
} from "@/ui/cards/card-width";

describe("calculateCardWidth", () => {
  it("fits columns of the preferred width and shares the usable width", () => {
    // 1200 - 30 = 1170 usable; ceil(1170 / 280) = 5 columns; 1170/5 - 10.
    expect(calculateCardWidth(1200, 280)).toBe(224);
  });

  it("uses the native scene and performer width tables", () => {
    expect(SCENE_ZOOM_WIDTHS).toEqual([280, 340, 480, 640]);
    expect(PERFORMER_ZOOM_WIDTHS).toEqual([240, 300, 375, 470]);
    // A wider preferred width means fewer columns: ceil(1170/640) = 2.
    expect(calculateCardWidth(1200, 640)).toBe(575);
  });
});

describe("isMobileScreen", () => {
  it("reads the native 576px breakpoint", () => {
    const matchMedia = vi.fn(() => ({ matches: true }));
    vi.stubGlobal("matchMedia", matchMedia);
    expect(isMobileScreen()).toBe(true);
    expect(matchMedia).toHaveBeenCalledWith(
      "only screen and (max-width: 576px)"
    );
    vi.unstubAllGlobals();
  });
});
