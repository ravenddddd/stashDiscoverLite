// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hostWithPort } from "@/lib/box-url";
import {
  invalidateLocalMemos,
  loadLinkedPerformers,
  localMemosDirty,
  markLocalMemosFresh,
  resolveSource,
} from "@/features/discover/data/source";

const boxes = [
  { name: "StashDB", endpoint: "https://stashdb.org/graphql", api_key: "k1" },
  { name: "JavStash", endpoint: "https://javstash.org/graphql", api_key: "k2" },
];

beforeEach(() => {
  localStorage.clear();
  invalidateLocalMemos();
  markLocalMemosFresh();
});

describe("hostWithPort", () => {
  it("takes the host, and degrades to the string", () => {
    expect(hostWithPort("https://stashdb.org/graphql")).toBe("stashdb.org");
    expect(hostWithPort("not a url")).toBe("not a url");
    expect(hostWithPort("")).toBe("");
  });
});

describe("resolveSource", () => {
  it("resolves the endpoint preference", () => {
    expect(
      resolveSource(boxes, {
        preferredBox: "https://javstash.org/graphql",
      })
    ).toEqual({
      name: "JavStash",
      endpoint: "https://javstash.org/graphql",
      apiKey: "k2",
      host: "javstash.org",
    });
  });

  it("accepts a name or an endpoint fragment", () => {
    expect(resolveSource(boxes, { preferredBox: "JavStash" })?.endpoint).toBe(
      "https://javstash.org/graphql"
    );
    expect(resolveSource(boxes, { preferredBox: "javstash" })?.endpoint).toBe(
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
        state: null,
      },
    ]);
  });

  it("carries the subscribed/ignored state with the snapshot", async () => {
    const call = graphql({
      findPerformers: {
        performers: [
          {
            id: 1,
            name: "Followed",
            custom_fields: { "plugin.stashDiscoverLite.state": "subscribed" },
            stash_ids: [
              { endpoint: "https://javstash.org/graphql", stash_id: "s1" },
            ],
          },
          {
            id: 2,
            name: "Hidden",
            custom_fields: { "plugin.stashDiscoverLite.state": "ignored" },
            stash_ids: [
              { endpoint: "https://javstash.org/graphql", stash_id: "s2" },
            ],
          },
          {
            // A value Stash's editor let through is not a state.
            id: 3,
            name: "Typo",
            custom_fields: { "plugin.stashDiscoverLite.state": "Subscribed" },
            stash_ids: [
              { endpoint: "https://javstash.org/graphql", stash_id: "s3" },
            ],
          },
        ],
      },
    });
    const linked = await loadLinkedPerformers(null, call);
    expect(linked.map((entry) => [entry.stashId, entry.state])).toEqual([
      ["s1", "subscribed"],
      ["s2", "ignored"],
      ["s3", null],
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
});
