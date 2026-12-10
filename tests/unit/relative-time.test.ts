/**
 * "2 hours ago", the plugin's one relative-time sentence.
 *
 * The settings page's last-sync line and the status note beside every list
 * read this; a caller that needs a verb adds the word.
 */
import { afterEach, describe, expect, it } from "vitest";
import { ageText } from "@/lib/relative-time";
import { setLocale } from "@/lib/i18n";

afterEach(() => {
  setLocale("");
});

describe("ageText", () => {
  it("counts up in the unit that reads best", () => {
    expect(ageText(30_000)).toBe("just now");
    expect(ageText(5 * 60_000)).toBe("5 minutes ago");
    expect(ageText(3 * 3_600_000)).toBe("3 hours ago");
    // Past a day the unit is the day, not "25 h".
    expect(ageText(30 * 3_600_000)).toBe("yesterday");
  });

  it("floors, so an age is never overstated", () => {
    // 2h35 is "2 hours ago", not 3.
    expect(ageText((2 * 60 + 35) * 60_000)).toBe("2 hours ago");
    // And a half minute is still "just now".
    expect(ageText(29_000)).toBe("just now");
  });

  it("says never for a value it cannot read", () => {
    expect(ageText(null)).toBe("never");
    expect(ageText(undefined)).toBe("never");
    expect(ageText(Number.NaN)).toBe("never");
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(ageText(5 * 60_000)).toBe("5\u5206\u949f\u524d");
  });
});
