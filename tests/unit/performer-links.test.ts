import { afterEach, describe, expect, it, vi } from "vitest";

const callGQL = vi.fn();
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => callGQL(...args),
}));

import { lookupPerformers, resetPerformerLinks } from "@/data/performer-links";

afterEach(() => {
  resetPerformerLinks();
  callGQL.mockReset();
});

function answer(performers: unknown[]): unknown {
  return { findPerformers: { performers } };
}

describe("performer links", () => {
  it("maps a box performer to the local one by stash id", async () => {
    callGQL.mockResolvedValue(
      answer([
        {
          id: "42",
          name: "Local",
          gender: "FEMALE",
          birthdate: "2000-01-02",
          country: "JP",
          image_path: "/performer/42/image",
          stash_ids: [
            {
              endpoint: "https://stashdb.org/graphql",
              stash_id: "BOX-1",
            },
          ],
        },
      ])
    );

    const result = await lookupPerformers("https://stashdb.org/graphql", [
      "BOX-1",
      "BOX-2",
    ]);

    expect(result.get("BOX-1")).toMatchObject({
      id: "42",
      name: "Local",
      birth_date: "2000-01-02",
      country: "JP",
      image_path: "/performer/42/image",
    });
    expect(result.has("BOX-2")).toBe(false);

    const query = String(callGQL.mock.calls[0]?.[0]);
    // One query for the whole card, not one alias per id.
    expect(query.match(/findPerformers/g)).toHaveLength(1);
    expect(query).toContain('stash_ids:["BOX-1","BOX-2"]');
    expect(query).toContain("modifier:EQUALS");
  });

  it("reads the plugin's state off the local record", async () => {
    callGQL.mockResolvedValue(
      answer([
        {
          id: "42",
          name: "Local",
          custom_fields: { "plugin.stashDiscoverLite.state": "subscribed" },
          stash_ids: [
            {
              endpoint: "https://stashdb.org/graphql",
              stash_id: "BOX-1",
            },
          ],
        },
      ])
    );

    const result = await lookupPerformers("https://stashdb.org/graphql", [
      "BOX-1",
    ]);
    expect(result.get("BOX-1")?.state).toBe("subscribed");
    // The popover needs the field in the answer to have it at all.
    expect(String(callGQL.mock.calls[0]?.[0])).toContain("custom_fields");
  });

  it("coalesces the lookups made together into one query", async () => {
    callGQL.mockResolvedValue(answer([]));
    await Promise.all([
      lookupPerformers("https://stashdb.org/graphql", ["BOX-1"]),
      lookupPerformers("https://stashdb.org/graphql", ["BOX-2"]),
    ]);
    expect(callGQL).toHaveBeenCalledTimes(1);
    const query = String(callGQL.mock.calls[0]?.[0]);
    expect(query).toContain("BOX-1");
    expect(query).toContain("BOX-2");
  });

  it("caches matches and misses", async () => {
    callGQL.mockResolvedValue(answer([]));

    await lookupPerformers("https://stashdb.org/graphql", ["BOX-1"]);
    await lookupPerformers("https://stashdb.org/graphql", ["BOX-1"]);

    expect(callGQL).toHaveBeenCalledTimes(1);
  });

  it("compares endpoint and id without case", async () => {
    callGQL.mockResolvedValue(
      answer([
        {
          id: "7",
          stash_ids: [
            {
              endpoint: "https://StashDB.org/graphql",
              stash_id: "box-1",
            },
          ],
        },
      ])
    );

    const result = await lookupPerformers("https://stashdb.org/graphql", [
      "BOX-1",
    ]);
    expect(result.get("BOX-1")?.id).toBe("7");
  });

  it("ignores a row whose stash id does not match", async () => {
    callGQL.mockResolvedValue(
      answer([
        {
          id: "8",
          stash_ids: [
            { endpoint: "https://stashdb.org/graphql", stash_id: "OTHER" },
          ],
        },
      ])
    );

    const result = await lookupPerformers("https://stashdb.org/graphql", [
      "BOX-1",
    ]);
    expect(result.size).toBe(0);
  });

  it("returns nothing when the query fails", async () => {
    callGQL.mockRejectedValue(new Error("down"));
    const result = await lookupPerformers("https://stashdb.org/graphql", [
      "BOX-1",
    ]);
    expect(result.size).toBe(0);
  });
});
