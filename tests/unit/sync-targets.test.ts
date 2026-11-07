import { describe, expect, it } from "vitest";
import { buildSyncTargets } from "@/sync/targets";

const BOXES = [
  { name: "StashDB", endpoint: "https://STASHDB.org/graphql" },
  { name: "JavStash", endpoint: "https://j/graphql" },
];

describe("buildSyncTargets", () => {
  it("takes subscriptions and adds the source-wide streams", () => {
    const targets = buildSyncTargets({
      boxes: BOXES,
      subscriptions: [
        {
          entityType: "performer",
          endpoint: "https://stashdb.org/graphql",
          stashId: "P1",
        },
        { entityType: "studio", endpoint: "https://j/graphql", stashId: "S1" },
      ],
    });

    expect(targets).toEqual([
      {
        endpoint: "https://stashdb.org/graphql",
        kind: "performer",
        targetId: "p1",
      },
      { endpoint: "https://j/graphql", kind: "studio", targetId: "s1" },
      { endpoint: "https://stashdb.org/graphql", kind: "recent", targetId: "" },
      {
        endpoint: "https://stashdb.org/graphql",
        kind: "trending",
        targetId: "",
      },
      { endpoint: "https://j/graphql", kind: "recent", targetId: "" },
      { endpoint: "https://j/graphql", kind: "trending", targetId: "" },
    ]);
  });

  it("crawls only what is subscribed, not the whole library", () => {
    // The library holding an entity makes it browsable; it does not queue it.
    const targets = buildSyncTargets({ boxes: BOXES, subscriptions: [] });
    expect(targets.map((target) => target.kind)).toEqual([
      "recent",
      "trending",
      "recent",
      "trending",
    ]);
  });

  it("dedupes the same entity subscribed twice", () => {
    const targets = buildSyncTargets({
      boxes: BOXES,
      subscriptions: [
        {
          entityType: "performer",
          endpoint: "https://stashdb.org/graphql",
          stashId: "P1",
        },
        {
          entityType: "performer",
          endpoint: "https://STASHDB.org/graphql",
          stashId: "p1",
        },
      ],
    });
    expect(
      targets.filter((target) => target.kind === "performer")
    ).toHaveLength(1);
  });

  it("ignores unknown sources, missing links and unknown entity types", () => {
    const targets = buildSyncTargets({
      boxes: BOXES,
      subscriptions: [
        {
          entityType: "performer",
          endpoint: "https://unknown/graphql",
          stashId: "X",
        },
        { entityType: "performer", endpoint: "https://j/graphql", stashId: "" },
        { entityType: "tag", endpoint: "https://j/graphql", stashId: "T" },
      ],
    });
    expect(targets.map((target) => target.kind)).toEqual([
      "recent",
      "trending",
      "recent",
      "trending",
    ]);
  });
});
