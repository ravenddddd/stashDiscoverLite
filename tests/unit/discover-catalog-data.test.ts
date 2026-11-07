import { describe, expect, it } from "vitest";
import type { CatalogListRow } from "@/data/catalog-rows";
import {
  catalogFilmItem,
  catalogRowToScene,
  catalogSceneItem,
} from "@/discover/data/catalog";

const row: CatalogListRow = {
  id: "s1",
  code: "ABC-001",
  title: "Title",
  release_date: "2026-01-02",
  duration: 3600,
  studio: { id: "st1", name: "Studio" },
  details: "Details",
  images: ["https://img.test/a.jpg"],
  tags: [{ id: "t1", name: "Drama" }],
  performers: [
    { id: "p1", name: "A", image: "https://img.test/p.jpg", image_local: "" },
  ],
  cover_local: "",
  shots_status: "",
};

describe("catalogRowToScene", () => {
  it("restores the nested shape the card and the pipeline read", () => {
    const scene = catalogRowToScene(row);
    expect(scene).toMatchObject({
      id: "s1",
      title: "Title",
      code: "ABC-001",
      release_date: "2026-01-02",
      duration: 3600,
      studio: { id: "st1", name: "Studio" },
      images: [{ url: "https://img.test/a.jpg" }],
      tags: [{ id: "t1", name: "Drama" }],
      urls: [],
    });
    expect(scene.performers).toEqual([
      {
        as: "",
        performer: {
          id: "p1",
          name: "A",
          images: [{ url: "https://img.test/p.jpg" }],
        },
      },
    ]);
  });

  it("keeps a missing studio and empty images", () => {
    const scene = catalogRowToScene({
      ...row,
      studio: null,
      images: [],
      performers: [{ id: "p1", name: "A", image: "" }],
    });
    expect(scene.studio).toBeNull();
    expect(scene.images).toEqual([]);
    expect(
      (scene.performers as Array<{ performer: { images: unknown[] } }>)[0]
        ?.performer.images
    ).toEqual([]);
  });
});

describe("catalogFilmItem", () => {
  it("keeps the source, the state and the store's film sources", () => {
    const item = catalogFilmItem(
      {
        endpoint: "https://javstash.org/graphql",
        name: "JavStash",
        apiKey: "k",
      },
      {
        key: "https://javstash.org/graphql:s1",
        state: "wanted",
        sources: [
          { endpoint: "https://javstash.org/graphql", id: "s1" },
          { endpoint: "https://stashdb.org/graphql", id: "s2" },
        ],
        scene: row,
      }
    );

    expect(item).toMatchObject({
      endpoint: "https://javstash.org/graphql",
      boxName: "JavStash",
      _dp: true,
      box: {
        name: "JavStash",
        endpoint: "https://javstash.org/graphql",
        api_key: "k",
      },
      images: [{ url: "https://img.test/a.jpg" }],
      state: "wanted",
    });
    expect(item.sources).toHaveLength(2);
    expect((item.scene as { id: string }).id).toBe("s1");
  });
});

describe("catalogSceneItem", () => {
  it("wraps a single row without inventing film metadata", () => {
    const item = catalogSceneItem(
      { endpoint: "https://javstash.org/graphql", name: "JavStash" },
      row
    );
    expect(item.endpoint).toBe("https://javstash.org/graphql");
    expect(item.state).toBeUndefined();
    expect(item.sources).toBeUndefined();
    expect((item.scene as { id: string }).id).toBe("s1");
  });
});
