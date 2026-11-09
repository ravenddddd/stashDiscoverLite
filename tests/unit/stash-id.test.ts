import { describe, expect, it } from "vitest";
import { boxIdFor } from "@/lib/stash-id";

describe("boxIdFor", () => {
  const ids = [
    { endpoint: "https://StashDB.org/graphql", stash_id: "box-stashdb" },
    { endpoint: "https://javstash.org/graphql", stash_id: "box-jav" },
    { endpoint: "", stash_id: "box-orphan" },
  ];

  it("picks the id that belongs to the source", () => {
    expect(boxIdFor(ids, "https://stashdb.org/graphql")).toBe("box-stashdb");
    expect(boxIdFor(ids, "https://javstash.org/graphql")).toBe("box-jav");
  });

  it("is empty for a source the entity is not linked to", () => {
    expect(boxIdFor(ids, "https://pmvstash.org/graphql")).toBe("");
    expect(boxIdFor(ids, "")).toBe("");
    expect(boxIdFor(null, "https://stashdb.org/graphql")).toBe("");
  });
});
