import { describe, expect, it } from "vitest";
import { sceneKey, sortScenesInPlace, type SceneItemLike } from "@/data/scenes";

function item(
  id: string,
  releaseDate: string,
  extra: Partial<SceneItemLike> = {}
): SceneItemLike {
  return {
    endpoint: "https://stashdb.org/graphql",
    scene: { id, release_date: releaseDate },
    ...extra,
  };
}

describe("sortScenesInPlace", () => {
  it("sorts newest first and leaves undated items last", () => {
    const items = [
      item("a", "2020-01-01"),
      item("b", ""),
      item("c", "2024-01-01"),
    ];
    expect(
      sortScenesInPlace(items, "DESC").map((entry) => entry.scene.id)
    ).toEqual(["c", "a", "b"]);
  });

  it("sorts oldest first and still leaves undated items last", () => {
    const items = [
      item("a", "2020-01-01"),
      item("b", ""),
      item("c", "2024-01-01"),
    ];
    expect(
      sortScenesInPlace(items, "ASC").map((entry) => entry.scene.id)
    ).toEqual(["a", "c", "b"]);
  });

  it("keeps the order of two undated items", () => {
    const items = [item("a", ""), item("b", "")];
    expect(
      sortScenesInPlace(items, "DESC").map((entry) => entry.scene.id)
    ).toEqual(["a", "b"]);
  });
});

describe("sceneKey", () => {
  it("falls back to the item's box endpoint", () => {
    expect(
      sceneKey({
        box: { endpoint: "https://javstash.org/graphql" },
        scene: { id: "X" },
      })
    ).toBe("https://javstash.org/graphql:x");
  });

  it("prefers the item's own endpoint", () => {
    expect(
      sceneKey({
        endpoint: "https://stashdb.org/graphql",
        box: { endpoint: "https://javstash.org/graphql" },
        scene: { id: "X" },
      })
    ).toBe("https://stashdb.org/graphql:x");
  });
});
