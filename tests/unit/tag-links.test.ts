import { afterEach, describe, expect, it, vi } from "vitest";

const callGQL = vi.fn();
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => callGQL(...args),
}));

import { lookupTags, resetTagLinks } from "@/data/tag-links";

afterEach(() => {
  resetTagLinks();
  callGQL.mockReset();
});

function answer(tags: unknown[]): unknown {
  return { findTags: { tags } };
}

describe("tag links", () => {
  it("maps a box tag to the local one by stash id", async () => {
    callGQL.mockResolvedValue(
      answer([
        {
          id: "2",
          name: "Local",
          stash_ids: [
            {
              endpoint: "https://javstash.org/graphql",
              stash_id: "T-1",
            },
          ],
        },
      ])
    );

    const result = await lookupTags("https://javstash.org/graphql", ["T-1"]);
    expect(result.get("T-1")).toEqual({
      id: "2",
      name: "Local",
      state: null,
    });
    const query = String(callGQL.mock.calls[0]?.[0]);
    // The card's tags are one query, not one alias per tag.
    expect(query.match(/findTags/g)).toHaveLength(1);
    expect(query).toContain('stash_ids:["T-1"]');
  });

  it("reads the plugin's state off the local record", async () => {
    callGQL.mockResolvedValue(
      answer([
        {
          id: "2",
          name: "Local",
          custom_fields: { "plugin.stashDiscoverLite.state": "subscribed" },
          stash_ids: [
            {
              endpoint: "https://javstash.org/graphql",
              stash_id: "T-1",
            },
          ],
        },
      ])
    );

    const result = await lookupTags("https://javstash.org/graphql", ["T-1"]);
    expect(result.get("T-1")?.state).toBe("subscribed");
  });

  it("coalesces the lookups made together into one query", async () => {
    callGQL.mockResolvedValue(answer([]));
    await Promise.all([
      lookupTags("https://javstash.org/graphql", ["T-1"]),
      lookupTags("https://javstash.org/graphql", ["T-2"]),
    ]);
    expect(callGQL).toHaveBeenCalledTimes(1);
    expect(String(callGQL.mock.calls[0]?.[0])).toContain("T-2");
  });

  it("splits a long list into batches", async () => {
    callGQL.mockResolvedValue(answer([]));
    const ids = Array.from({ length: 150 }, (_, index) => `T-${index}`);

    await lookupTags("https://javstash.org/graphql", ids);

    expect(callGQL).toHaveBeenCalledTimes(2);
  });

  it("caches matches and misses", async () => {
    callGQL.mockResolvedValue(answer([]));

    await lookupTags("https://javstash.org/graphql", ["T-1"]);
    await lookupTags("https://javstash.org/graphql", ["T-1"]);

    expect(callGQL).toHaveBeenCalledTimes(1);
  });

  it("ignores a row whose stash id does not match", async () => {
    callGQL.mockResolvedValue(
      answer([
        {
          id: "3",
          stash_ids: [
            { endpoint: "https://javstash.org/graphql", stash_id: "OTHER" },
          ],
        },
      ])
    );

    const result = await lookupTags("https://javstash.org/graphql", ["T-1"]);
    expect(result.size).toBe(0);
  });
});
