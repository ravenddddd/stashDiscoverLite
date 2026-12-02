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

describe("tag links", () => {
  it("maps a box tag to the local one by stash id", async () => {
    callGQL.mockResolvedValue({
      p0: {
        tags: [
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
        ],
      },
    });

    const result = await lookupTags("https://javstash.org/graphql", ["T-1"]);
    expect(result.get("T-1")).toEqual({
      id: "2",
      name: "Local",
      state: null,
    });
  });

  it("reads the plugin's state off the local record", async () => {
    callGQL.mockResolvedValue({
      p0: {
        tags: [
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
        ],
      },
    });

    const result = await lookupTags("https://javstash.org/graphql", ["T-1"]);
    expect(result.get("T-1")?.state).toBe("subscribed");
  });

  it("sends more than twenty ids as separate batches", async () => {
    callGQL.mockResolvedValue({});
    const ids = Array.from({ length: 25 }, (_, index) => `T-${index}`);

    await lookupTags("https://javstash.org/graphql", ids);

    expect(callGQL).toHaveBeenCalledTimes(2);
    expect(String(callGQL.mock.calls[0]?.[0]).match(/findTags/g)?.length).toBe(
      20
    );
    expect(String(callGQL.mock.calls[1]?.[0]).match(/findTags/g)?.length).toBe(
      5
    );
  });

  it("caches matches and misses", async () => {
    callGQL.mockResolvedValue({ p0: { tags: [] } });

    await lookupTags("https://javstash.org/graphql", ["T-1"]);
    await lookupTags("https://javstash.org/graphql", ["T-1"]);

    expect(callGQL).toHaveBeenCalledTimes(1);
  });

  it("ignores a row whose stash id does not match", async () => {
    callGQL.mockResolvedValue({
      p0: {
        tags: [
          {
            id: "3",
            stash_ids: [
              { endpoint: "https://javstash.org/graphql", stash_id: "OTHER" },
            ],
          },
        ],
      },
    });

    const result = await lookupTags("https://javstash.org/graphql", ["T-1"]);
    expect(result.size).toBe(0);
  });
});
