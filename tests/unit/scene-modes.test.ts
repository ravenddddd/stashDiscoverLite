/**
 * The scenes tab's mode table, with the two lists the reader can switch off.
 *
 * The settings are passed in here: the module's reads default to the loaded
 * snapshot, and a test names the map it wants.
 */
import { describe, expect, it } from "vitest";
import {
  enabledMode,
  enabledSceneModes,
  MODE_VIEWS,
  modeFromSearch,
  modeParam,
  sceneModeEnabled,
} from "@/features/scenes/modes";

const BOTH_OFF = { latestEnabled: false, trendEnabled: false };

describe("sceneModeEnabled", () => {
  it("follows the two list switches", () => {
    expect(sceneModeEnabled("newest", { latestEnabled: false })).toBe(false);
    expect(sceneModeEnabled("trending", { trendEnabled: false })).toBe(false);
    expect(sceneModeEnabled("newest", BOTH_OFF)).toBe(false);
  });

  it("leaves the other modes on, and an unset switch on", () => {
    for (const id of ["subscribed", "cached", "search"]) {
      expect(sceneModeEnabled(id, BOTH_OFF)).toBe(true);
    }
    expect(sceneModeEnabled("newest", {})).toBe(true);
    expect(sceneModeEnabled("trending", {})).toBe(true);
  });
});

describe("enabledSceneModes", () => {
  it("drops a switched-off list from the tab row", () => {
    expect(enabledSceneModes({ trendEnabled: false }).map((m) => m.id)).toEqual(
      ["subscribed", "newest", "cached", "search"]
    );
    expect(enabledSceneModes(BOTH_OFF).map((m) => m.id)).toEqual([
      "subscribed",
      "cached",
      "search",
    ]);
  });
});

describe("modeFromSearch", () => {
  it("opens the cached list for a switched-off list", () => {
    expect(modeFromSearch("?mode=trending", BOTH_OFF)).toBe("cached");
    expect(modeFromSearch("?mode=newest", BOTH_OFF)).toBe("cached");
  });

  it("keeps a mode that is on", () => {
    expect(modeFromSearch("?mode=trending", {})).toBe("trending");
  });

  it("opens the cached list when the address names no mode", () => {
    expect(modeFromSearch("", BOTH_OFF)).toBe("cached");
    expect(modeFromSearch("?mode=bogus", {})).toBe("cached");
  });
});

describe("enabledMode", () => {
  it("answers the cached list for a closed list only", () => {
    expect(enabledMode("newest", { latestEnabled: false })).toBe("cached");
    expect(enabledMode("cached", BOTH_OFF)).toBe("cached");
    // A view that is not a mode is not the mode table's to rewrite.
    expect(enabledMode("overview", BOTH_OFF)).toBe("overview");
  });
});

describe("modeParam", () => {
  it("writes a known mode, and the default for an unset or unknown one", () => {
    // The state starts empty until the scenes tab opens a mode; the codec is
    // where that becomes an address, so the fallback lives here too.
    expect(modeParam("trending")).toBe("trending");
    expect(modeParam("")).toBe("cached");
    expect(modeParam("bogus")).toBe("cached");
  });
});

describe("MODE_VIEWS", () => {
  it("still names every mode, switched on or not", () => {
    expect(MODE_VIEWS).toEqual([
      "subscribed",
      "newest",
      "trending",
      "cached",
      "search",
    ]);
  });
});
