// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { storePrefs, storePrefsReset } from "@/discover/prefs";

afterEach(() => {
  (window as unknown as { SDR?: unknown }).SDR = undefined;
});

describe("the preferences bridge", () => {
  it("hands the blob to the main bundle", () => {
    const prefs = vi.fn();
    (window as unknown as { SDR?: unknown }).SDR = { store: { prefs } };
    storePrefs('{"perPage":24}');
    expect(prefs).toHaveBeenCalledWith('{"perPage":24}');
  });

  it("asks for a reset", () => {
    const prefsReset = vi.fn();
    (window as unknown as { SDR?: unknown }).SDR = { store: { prefsReset } };
    storePrefsReset();
    expect(prefsReset).toHaveBeenCalled();
  });

  it("is a no-op without the bridge", () => {
    expect(() => storePrefs("{}")).not.toThrow();
    expect(() => storePrefsReset()).not.toThrow();
  });
});
