import { afterEach, describe, expect, it, vi } from "vitest";

const callGQL = vi.fn();
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => callGQL(...args),
}));

import { lookupStudios, resetStudioLinks } from "@/data/studio-links";

afterEach(() => {
  resetStudioLinks();
  callGQL.mockReset();
});

function answer(studios: unknown[]): unknown {
  return { findStudios: { studios } };
}

describe("studio links", () => {
  it("maps a box studio to the local one by stash id", async () => {
    callGQL.mockResolvedValue(
      answer([
        {
          id: "2",
          name: "Local",
          stash_ids: [
            {
              endpoint: "https://javstash.org/graphql",
              stash_id: "S-1",
            },
          ],
        },
      ])
    );

    const result = await lookupStudios("https://javstash.org/graphql", ["S-1"]);
    expect(result.get("S-1")).toEqual({ id: "2", name: "Local" });
    const query = String(callGQL.mock.calls[0]?.[0]);
    // The card's studios are one query, not one alias per studio.
    expect(query.match(/findStudios/g)).toHaveLength(1);
    expect(query).toContain('stash_ids:["S-1"]');
  });

  it("coalesces the lookups made together into one query", async () => {
    callGQL.mockResolvedValue(answer([]));
    await Promise.all([
      lookupStudios("https://javstash.org/graphql", ["S-1"]),
      lookupStudios("https://javstash.org/graphql", ["S-2"]),
    ]);
    expect(callGQL).toHaveBeenCalledTimes(1);
    expect(String(callGQL.mock.calls[0]?.[0])).toContain("S-2");
  });

  it("splits a long list into batches of twenty", async () => {
    callGQL.mockResolvedValue(answer([]));
    const ids = Array.from({ length: 41 }, (_, index) => `S-${index}`);

    await lookupStudios("https://javstash.org/graphql", ids);

    expect(callGQL).toHaveBeenCalledTimes(3);
  });

  it("caches matches and misses", async () => {
    callGQL.mockResolvedValue(answer([]));

    await lookupStudios("https://javstash.org/graphql", ["S-1"]);
    await lookupStudios("https://javstash.org/graphql", ["S-1"]);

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

    const result = await lookupStudios("https://javstash.org/graphql", ["S-1"]);
    expect(result.size).toBe(0);
  });
});
