import { describe, expect, it } from "vitest";
import {
  isBoxPageOutOfWindow,
  isSceneOwned,
  sceneOwnershipKey,
  selectionKey,
  sortMissingScenes,
  type SceneItemLike,
} from "../../src/data/scenes";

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

describe("sortMissingScenes", () => {
  it("sorts newest first and leaves undated items last", () => {
    const items = [
      item("a", "2020-01-01"),
      item("b", ""),
      item("c", "2024-01-01"),
    ];
    expect(
      sortMissingScenes(items, "DESC").map((entry) => entry.scene.id)
    ).toEqual(["c", "a", "b"]);
  });

  it("sorts oldest first and still leaves undated items last", () => {
    const items = [
      item("a", "2020-01-01"),
      item("b", ""),
      item("c", "2024-01-01"),
    ];
    expect(
      sortMissingScenes(items, "ASC").map((entry) => entry.scene.id)
    ).toEqual(["a", "c", "b"]);
  });

  it("keeps the order of two undated items", () => {
    const items = [item("a", ""), item("b", "")];
    expect(
      sortMissingScenes(items, "DESC").map((entry) => entry.scene.id)
    ).toEqual(["a", "b"]);
  });
});

describe("isBoxPageOutOfWindow", () => {
  const direction = { recentCutoff: "2024-01-01", previewCutoff: "2026-12-31" };

  it("stops a descending page whose oldest item is past the recent cutoff", () => {
    expect(
      isBoxPageOutOfWindow([item("a", "2024-06-01"), item("b", "2023-01-01")], {
        sortDir: "DESC",
        ...direction,
      })
    ).toBe(true);
  });

  it("keeps a descending page whose oldest item is still inside", () => {
    expect(
      isBoxPageOutOfWindow([item("a", "2025-06-01"), item("b", "2024-06-01")], {
        sortDir: "DESC",
        ...direction,
      })
    ).toBe(false);
  });

  it("stops an ascending page past the preview cutoff", () => {
    expect(
      isBoxPageOutOfWindow([item("a", "2027-06-01")], {
        sortDir: "ASC",
        ...direction,
      })
    ).toBe(true);
  });

  it("is false when the limit is unlimited or the page has no dates", () => {
    expect(
      isBoxPageOutOfWindow([item("a", "1900-01-01")], {
        sortDir: "DESC",
        recentCutoff: null,
        previewCutoff: null,
      })
    ).toBe(false);
    expect(
      isBoxPageOutOfWindow([item("a", "")], {
        sortDir: "DESC",
        ...direction,
      })
    ).toBe(false);
    expect(isBoxPageOutOfWindow([], { sortDir: "DESC", ...direction })).toBe(
      false
    );
  });
});

describe("sceneOwnershipKey", () => {
  it("lower-cases both halves", () => {
    expect(
      sceneOwnershipKey({
        endpoint: "HTTPS://StashDB.org/graphql",
        scene: { id: "ABC" },
      })
    ).toBe("https://stashdb.org/graphql:abc");
  });
});

describe("isSceneOwned", () => {
  const entry = item("abc", "2024-01-01");

  it("recognises a scene by its box id", () => {
    expect(
      isSceneOwned(entry, { "https://stashdb.org/graphql:abc": true })
    ).toBe(true);
  });

  it("recognises a scene imported from another source by its code", () => {
    expect(
      isSceneOwned(
        { ...entry, scene: { id: "abc", code: " ABC-123 " } },
        {
          "code:abc-123": true,
        }
      )
    ).toBe(true);
  });

  it("is false when neither key is present", () => {
    expect(isSceneOwned(entry, {})).toBe(false);
  });
});

describe("selectionKey", () => {
  it("falls back to the item's box endpoint", () => {
    expect(
      selectionKey({
        box: { endpoint: "https://javstash.org/graphql" },
        scene: { id: "X" },
      })
    ).toBe("https://javstash.org/graphql:x");
  });

  it("prefers the item's own endpoint", () => {
    expect(
      selectionKey({
        endpoint: "https://stashdb.org/graphql",
        box: { endpoint: "https://javstash.org/graphql" },
        scene: { id: "X" },
      })
    ).toBe("https://stashdb.org/graphql:x");
  });
});
