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
  it("opens the subscription feed for a switched-off list", () => {
    expect(modeFromSearch("?mode=trending", BOTH_OFF)).toBe("subscribed");
    expect(modeFromSearch("?mode=newest", BOTH_OFF)).toBe("subscribed");
  });

  it("keeps a mode that is on", () => {
    expect(modeFromSearch("?mode=trending", {})).toBe("trending");
    expect(modeFromSearch("", BOTH_OFF)).toBe("subscribed");
  });
});

describe("enabledMode", () => {
  it("answers the subscription feed for a closed list only", () => {
    expect(enabledMode("newest", { latestEnabled: false })).toBe("subscribed");
    expect(enabledMode("cached", BOTH_OFF)).toBe("cached");
    // A view that is not a mode is not the mode table's to rewrite.
    expect(enabledMode("overview", BOTH_OFF)).toBe("overview");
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
