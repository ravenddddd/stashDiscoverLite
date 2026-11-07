// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  FOLLOW_KEY,
  followHas,
  followList,
  followStore,
  followToggle,
} from "@/discover/stores";

beforeEach(() => {
  localStorage.clear();
  setLocale("");
  // The bridge belongs to the main bundle; tests stub it per case.
  (window as unknown as { SDR?: unknown }).SDR = undefined;
});

afterEach(() => {
  setLocale("");
  (window as unknown as { SDR?: unknown }).SDR = undefined;
});

describe("follows", () => {
  it("adds, persists and removes", () => {
    expect(
      followToggle({
        stashId: "p1",
        name: "A",
        endpoint: "https://box/graphql",
      })
    ).toBe(true);
    expect(followHas("p1")).toBe(true);
    expect(JSON.parse(localStorage.getItem(FOLLOW_KEY) || "{}")).toMatchObject({
      performers: { p1: { name: "A" } },
    });

    expect(followToggle({ stashId: "p1" })).toBe(false);
    expect(followHas("p1")).toBe(false);
  });

  it("lists the newest follow first", () => {
    const now = Date.now();
    localStorage.setItem(
      FOLLOW_KEY,
      JSON.stringify({
        performers: {
          a: { stashId: "a", addedAt: now - 1000 },
          b: { stashId: "b", addedAt: now },
        },
      })
    );
    expect(followList().map((entry) => entry.stashId)).toEqual(["b", "a"]);
  });

  it("survives an unreadable record", () => {
    localStorage.setItem(FOLLOW_KEY, "{not json");
    expect(followStore().performers).toEqual({});
  });

  it("mirrors both directions through the bridge", () => {
    const followSet = vi.fn();
    const followDel = vi.fn();
    (window as unknown as { SDR?: unknown }).SDR = {
      store: { followSet, followDel },
    };
    followToggle({ stashId: "p1", endpoint: "https://box/graphql" });
    expect(followSet).toHaveBeenCalledWith(
      expect.objectContaining({ stashId: "p1" })
    );
    followToggle({ stashId: "p1", endpoint: "https://box/graphql" });
    expect(followDel).toHaveBeenCalledWith("https://box/graphql", "p1");
  });
});
