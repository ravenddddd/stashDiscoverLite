// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { dpSetPrefs } from "@/discover/state";
import {
  computeUnread,
  FOLLOW_KEY,
  followHas,
  followList,
  followStore,
  followToggle,
  publishUnread,
  readIs,
  readMark,
  READ_KEY,
  READ_TTL_MS,
  resetReadMemo,
  sceneKey,
  UNREAD_CHANGED_EVENT,
  UNREAD_KEY,
} from "@/discover/stores";

beforeEach(() => {
  localStorage.clear();
  setLocale("");
  resetReadMemo();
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

describe("read marks", () => {
  it("keys by lowercased endpoint and id", () => {
    expect(sceneKey("HTTPS://Box/GraphQL", "ABC")).toBe(
      "https://box/graphql:abc"
    );
  });

  it("round-trip and mirror", () => {
    const readMarkBridge = vi.fn();
    (window as unknown as { SDR?: unknown }).SDR = {
      store: { readMark: readMarkBridge },
    };
    readMark("https://box/graphql", "s1");
    expect(readIs("https://box/graphql", "s1")).toBe(true);
    expect(readIs("https://other/graphql", "s1")).toBe(false);
    expect(readMarkBridge).toHaveBeenCalledWith(
      "https://box/graphql:s1",
      expect.any(Number)
    );
  });

  it("sweeps expired marks on the next write", () => {
    localStorage.setItem(
      READ_KEY,
      JSON.stringify({
        marks: { "https://box/graphql:old": Date.now() - READ_TTL_MS - 1000 },
      })
    );
    resetReadMemo();
    readMark("https://box/graphql", "new");
    const marks = JSON.parse(localStorage.getItem(READ_KEY) || "{}").marks;
    expect(marks["https://box/graphql:old"]).toBeUndefined();
    expect(marks["https://box/graphql:new"]).toBeTypeOf("number");
  });
});

describe("computeUnread", () => {
  const data = {
    actorsWithNew: [
      {
        performer: { stashId: "p1" },
        items: [
          { endpoint: "https://box/graphql", scene: { id: "s1" } },
          { endpoint: "https://box/graphql", scene: { id: "s2" } },
        ],
      },
      {
        performer: { stashId: "p2" },
        items: [{ endpoint: "https://box/graphql", scene: { id: "s3" } }],
      },
    ],
  };

  it("counts only followed performers", () => {
    followToggle({ stashId: "p1" });
    expect(computeUnread(data)).toBe(2);
  });

  it("drops the scenes that were opened", () => {
    followToggle({ stashId: "p1" });
    readMark("https://box/graphql", "s1");
    expect(computeUnread(data)).toBe(1);
  });

  it("ignores previews unless the switch says otherwise", () => {
    const withPreview = {
      actorsWithNew: [
        {
          performer: { stashId: "p1" },
          items: [
            {
              endpoint: "https://box/graphql",
              scene: { id: "s9", release_date: "2999-01-01" },
            },
          ],
        },
      ],
    };
    followToggle({ stashId: "p1" });
    expect(computeUnread(withPreview)).toBe(0);
    dpSetPrefs({ notifyPreviewScenes: true });
    expect(computeUnread(withPreview)).toBe(1);
  });

  it("is zero without data", () => {
    expect(computeUnread(null)).toBe(0);
  });
});

describe("publishUnread", () => {
  it("stores the count for the nav badge and announces it", () => {
    const listener = vi.fn();
    window.addEventListener(UNREAD_CHANGED_EVENT, listener);
    publishUnread(4);

    expect(JSON.parse(localStorage.getItem(UNREAD_KEY) || "{}").n).toBe(4);
    expect(listener).toHaveBeenCalledTimes(1);
    expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toBe(4);
    window.removeEventListener(UNREAD_CHANGED_EVENT, listener);
  });
});
