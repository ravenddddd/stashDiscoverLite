import { describe, expect, it } from "vitest";
import { buildSyncTargets } from "../../src/sync/targets";

const BOXES = [
  { name: "StashDB", endpoint: "https://STASHDB.org/graphql" },
  { name: "JavStash", endpoint: "https://j/graphql" },
];

describe("buildSyncTargets", () => {
  it("takes performers, studios and followed from configured sources only", () => {
    const targets = buildSyncTargets({
      boxes: BOXES,
      performers: [
        {
          id: "1",
          stash_ids: [
            { endpoint: "https://stashdb.org/graphql", stash_id: "P1" },
            { endpoint: "https://unknown/graphql", stash_id: "ignored" },
          ],
        },
      ],
      studios: [
        {
          id: "s1",
          stash_ids: [{ endpoint: "https://j/graphql", stash_id: "S1" }],
        },
      ],
      followed: [{ endpoint: "https://j/graphql", stashId: "PF" }],
    });

    expect(targets).toEqual([
      {
        endpoint: "https://stashdb.org/graphql",
        kind: "performer",
        targetId: "p1",
      },
      { endpoint: "https://j/graphql", kind: "studio", targetId: "s1" },
      { endpoint: "https://j/graphql", kind: "performer", targetId: "pf" },
      { endpoint: "https://stashdb.org/graphql", kind: "recent", targetId: "" },
      { endpoint: "https://j/graphql", kind: "recent", targetId: "" },
    ]);
  });

  it("dedupes the same entity reached through several rows", () => {
    const targets = buildSyncTargets({
      boxes: BOXES,
      performers: [
        {
          id: "1",
          stash_ids: [
            { endpoint: "https://stashdb.org/graphql", stash_id: "P1" },
          ],
        },
        {
          id: "2",
          stash_ids: [
            { endpoint: "https://STASHDB.org/graphql", stash_id: "p1" },
          ],
        },
      ],
      studios: [],
    });

    expect(
      targets.filter((target) => target.kind === "performer")
    ).toHaveLength(1);
  });

  it("ignores entities with no ids and unknown sources", () => {
    const targets = buildSyncTargets({
      boxes: BOXES,
      performers: [
        { id: "1", stash_ids: [] },
        {
          id: "2",
          stash_ids: [{ endpoint: "https://unknown/graphql", stash_id: "X" }],
        },
      ],
      studios: [],
      followed: [{ endpoint: "https://unknown/graphql", stashId: "Y" }],
    });

    expect(targets.map((target) => target.kind)).toEqual(["recent", "recent"]);
  });
});
