/**
 * One local entity, several source ids: the stream key and the scan scope
 * both name the whole set, sorted, so every surface agrees on one list.
 */
import { describe, expect, it } from "vitest";
import { scanScope } from "@/api/catalog";
import { entityStream } from "@/features/tab/data/catalog-tab";

describe("entity id sets", () => {
  it("canonicalises the stream key", () => {
    expect(entityStream("tag", ["t2", "t1", "t1"])).toBe("entity:tag:t1,t2");
    // One id keeps the old spelling, so stored rows stay valid.
    expect(entityStream("tag", ["only"])).toBe("entity:tag:only");
  });

  it("writes the scan scope as a comma-separated id list", () => {
    expect(scanScope("https://box/graphql", "tag", ["t2", "t1"])).toBe(
      "entity:https://box/graphql|tag|t1,t2"
    );
  });
});
