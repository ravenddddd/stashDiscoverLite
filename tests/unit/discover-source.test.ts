// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dpSetPrefs } from "@/discover/state";
import {
  hostOf,
  invalidateLocalMemos,
  loadLinkedPerformers,
  loadOwnedKeys,
  localMemosDirty,
  markLocalMemosFresh,
  resolveSource,
} from "@/discover/data/source";

const boxes = [
  { name: "StashDB", endpoint: "https://stashdb.org/graphql", api_key: "k1" },
  { name: "JavStash", endpoint: "https://javstash.org/graphql", api_key: "k2" },
];

beforeEach(() => {
  localStorage.clear();
  invalidateLocalMemos();
  markLocalMemosFresh();
});

describe("hostOf", () => {
  it("takes the host, and degrades to the string", () => {
    expect(hostOf("https://stashdb.org/graphql")).toBe("stashdb.org");
    expect(hostOf("not a url")).toBe("not a url");
    expect(hostOf("")).toBe("");
  });
});

describe("resolveSource", () => {
  it("prefers the stored endpoint", () => {
    dpSetPrefs({ source: "https://javstash.org/graphql" });
    expect(resolveSource(boxes, null)).toEqual({
      name: "JavStash",
      endpoint: "https://javstash.org/graphql",
      apiKey: "k2",
      host: "javstash.org",
    });
  });

  it("accepts a stored name, then the yml preference", () => {
    dpSetPrefs({ source: "JavStash" });
    expect(resolveSource(boxes, null)?.endpoint).toBe(
      "https://javstash.org/graphql"
    );
    dpSetPrefs({ source: "" });
    expect(resolveSource(boxes, { preferredBox: "JavStash" })?.endpoint).toBe(
      "https://javstash.org/graphql"
    );
  });

  it("falls back to the first box, and to nothing", () => {
    expect(resolveSource(boxes, null)?.endpoint).toBe(
      "https://stashdb.org/graphql"
    );
    expect(resolveSource([], null)).toBeNull();
  });
});

describe("local queries", () => {
  const graphql = (payload: unknown) => vi.fn().mockResolvedValue(payload);

  it("maps performers linked to this source only", async () => {
    const call = graphql({
      findPerformers: {
        performers: [
          {
            id: 1,
            name: "Yua",
            favorite: true,
            image_path: "/p1.jpg",
            stash_ids: [
              { endpoint: "https://javstash.org/graphql", stash_id: "s1" },
            ],
          },
          {
            id: 2,
            name: "Other",
            stash_ids: [{ endpoint: "https://other/graphql", stash_id: "s2" }],
          },
        ],
      },
    });
    const linked = await loadLinkedPerformers(
      ["https://javstash.org/graphql"],
      call
    );
    expect(linked).toEqual([
      {
        localId: "1",
        stashId: "s1",
        endpoint: "https://javstash.org/graphql",
        name: "Yua",
        image: "/p1.jpg",
        favorite: true,
      },
    ]);
  });

  it("returns every link when it is asked for all sources", async () => {
    const call = graphql({
      findPerformers: {
        performers: [
          {
            id: 1,
            name: "Yua",
            stash_ids: [
              { endpoint: "https://javstash.org/graphql", stash_id: "s1" },
              { endpoint: "https://stashdb.org/graphql", stash_id: "t1" },
            ],
          },
        ],
      },
    });
    const linked = await loadLinkedPerformers(null, call);
    expect(linked.map((entry) => entry.stashId)).toEqual(["s1", "t1"]);
    expect(linked.every((entry) => entry.localId === "1")).toBe(true);
  });

  it("memoises per source until invalidation", async () => {
    const call = graphql({ findPerformers: { performers: [] } });
    await loadLinkedPerformers(["https://javstash.org/graphql"], call);
    await loadLinkedPerformers(["https://javstash.org/graphql"], call);
    expect(call).toHaveBeenCalledTimes(1);

    invalidateLocalMemos();
    expect(localMemosDirty()).toBe(true);
    await loadLinkedPerformers(["https://javstash.org/graphql"], call);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("builds both owned-key forms", async () => {
    const call = graphql({
      findScenes: {
        scenes: [
          {
            code: "ABC-123",
            stash_ids: [
              { endpoint: "https://JavStash.org/graphql", stash_id: "ABC" },
            ],
          },
          { code: null, stash_ids: [] },
        ],
      },
    });
    const keys = await loadOwnedKeys(call);
    expect(keys["https://javstash.org/graphql:abc"]).toBe(true);
    expect(keys["code:abc-123"]).toBe(true);
  });
});
