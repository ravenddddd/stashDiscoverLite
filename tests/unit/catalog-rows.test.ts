import { describe, expect, it } from "vitest";
import type { BoxScene, BoxScenePage } from "@/api/box-types";
import { toCatalogRows } from "@/data/catalog-rows";

function scene(overrides: Partial<BoxScene> = {}): BoxScene {
  return {
    id: "s1",
    title: "Title",
    code: "ABC-001",
    details: "details",
    release_date: "2024-01-01",
    production_date: "2023-12-01",
    director: "Director",
    duration: 3600,
    urls: [{ url: "https://example/1", site: { name: "Site" } }],
    studio: { id: "st1", name: "Studio" },
    performers: [
      {
        as: "",
        performer: {
          id: "p1",
          name: "A",
          gender: "FEMALE",
          birth_date: "1990-01-02",
          country: "JP",
          images: [{ url: "https://img/a.jpg" }],
        },
      },
      {
        as: "",
        performer: { id: "p2", name: "B", images: [] },
      },
    ],
    tags: [
      { id: "t1", name: "Tag One" },
      { id: "t2", name: "Tag Two" },
    ],
    images: [{ url: "https://img/1.jpg" }, { url: "https://img/2.jpg" }],
    ...overrides,
  };
}

function page(scenes: BoxScene[]): BoxScenePage {
  return { count: scenes.length, scenes, hasMore: false };
}

describe("toCatalogRows", () => {
  it("flattens a scene to what the catalog stores", () => {
    expect(toCatalogRows(page([scene()]))).toEqual([
      {
        id: "s1",
        code: "ABC-001",
        title: "Title",
        release_date: "2024-01-01",
        production_date: "2023-12-01",
        director: "Director",
        duration: 3600,
        studio: { id: "st1", name: "Studio" },
        details: "details",
        images: ["https://img/1.jpg"],
        urls: [
          {
            url: "https://example/1",
            site: "Site",
            icon: "",
            category: "",
            category_order: 0,
          },
        ],
        tags: [
          { id: "t1", name: "Tag One" },
          { id: "t2", name: "Tag Two" },
        ],
        performers: [
          {
            id: "p1",
            name: "A",
            image: "https://img/a.jpg",
            gender: "FEMALE",
            birth_date: "1990-01-02",
            country: "JP",
          },
          {
            id: "p2",
            name: "B",
            image: "",
            gender: "",
            birth_date: "",
            country: "",
          },
        ],
      },
    ]);
  });

  it("keeps a scene without a studio or code", () => {
    const rows = toCatalogRows(
      page([scene({ code: "", studio: null, images: [] })])
    );
    expect(rows[0]?.studio).toBeNull();
    expect(rows[0]?.code).toBe("");
    expect(rows[0]?.images).toEqual([]);
  });

  it("drops a performer entry with no id", () => {
    const rows = toCatalogRows(
      page([
        scene({
          performers: [
            { as: "", performer: { id: "", name: "Broken", images: [] } },
          ],
        }),
      ])
    );
    expect(rows[0]?.performers).toEqual([]);
  });

  it("is empty for no page", () => {
    expect(toCatalogRows(null)).toEqual([]);
    expect(toCatalogRows(undefined)).toEqual([]);
    expect(toCatalogRows(page([]))).toEqual([]);
  });
});
