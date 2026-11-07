import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/api/catalog", () => ({ catalogFilms: vi.fn() }));

import { catalogFilms } from "@/api/catalog";
import {
  catalogDetailToScene,
  catalogRowToScene,
  loadCatalogTab,
} from "@/features/tab/data/catalog-tab";
import type { CatalogListRow, CatalogSceneRow } from "@/data/catalog-rows";

const mockFilms = vi.mocked(catalogFilms);

/** The card projection: what `catalog.query` sends. */
function listRow(overrides: Partial<CatalogListRow> = {}): CatalogListRow {
  return {
    id: "s1",
    code: "ABC-001",
    title: "Title",
    release_date: "2024-01-01",
    duration: 3600,
    studio: { id: "st1", name: "Studio" },
    details: "details",
    images: ["https://img/1.jpg"],
    tags: [{ id: "t1", name: "Tag One" }],
    performers: [{ id: "p1", name: "A", image: "https://img/a.jpg" }],
    ...overrides,
  };
}

/** The full row `catalog.scene` sends, for the modal's detail pass. */
function row(overrides: Partial<CatalogSceneRow> = {}): CatalogSceneRow {
  return {
    ...listRow(),
    production_date: "2023-12-01",
    director: "Director",
    urls: [{ url: "https://example/1", site: "" }],
    performers: [
      {
        id: "p1",
        name: "A",
        image: "https://img/a.jpg",
        gender: "FEMALE",
        birth_date: "1990-01-02",
        country: "JP",
      },
    ],
    ...overrides,
  };
}

beforeEach(() => mockFilms.mockReset());

describe("catalogRowToScene", () => {
  it("maps a card row to the shape the card uses", () => {
    expect(catalogRowToScene(listRow())).toEqual({
      id: "s1",
      title: "Title",
      code: "ABC-001",
      details: "details",
      release_date: "2024-01-01",
      duration: 3600,
      urls: [],
      studio: { id: "st1", name: "Studio" },
      performers: [
        {
          as: "",
          performer: {
            id: "p1",
            name: "A",
            images: [{ url: "https://img/a.jpg" }],
          },
        },
      ],
      tags: [{ id: "t1", name: "Tag One" }],
      images: [{ url: "https://img/1.jpg" }],
    });
  });

  it("keeps a studio-less and performer-less row valid", () => {
    const scene = catalogRowToScene(
      listRow({ studio: null, performers: [], tags: [], images: [] })
    );
    expect(scene.studio).toBeNull();
    expect(scene.performers).toEqual([]);
    expect(scene.images).toEqual([]);
  });
});

describe("catalogDetailToScene", () => {
  it("adds the URL list and the production fields the list leaves out", () => {
    const scene = catalogDetailToScene(row());
    expect(scene.urls).toEqual([
      {
        url: "https://example/1",
        site: { name: "", icon: "", icon_local: "", category: null },
      },
    ]);
    expect(scene.production_date).toBe("2023-12-01");
    expect(scene.director).toBe("Director");
    expect(scene.performers[0]?.performer).toMatchObject({
      gender: "FEMALE",
      birth_date: "1990-01-02",
      country: "JP",
    });
  });
});

/** One film as `catalog.films` answers: the card plus its state and sources. */
function film(
  overrides: Partial<CatalogListRow> = {},
  state = "none",
  sources = [{ endpoint: "https://a/graphql", id: "s1" }]
) {
  return {
    key: `https://a/graphql:${overrides.id ?? "s1"}`,
    state,
    sources,
    scene: listRow(overrides),
  };
}

describe("loadCatalogTab", () => {
  const boxes = [
    { name: "StashDB", endpoint: "https://a/graphql" },
    { name: "No Id", endpoint: "https://b/graphql" },
  ];

  it("queries only sources linked to the entity and filters missing", async () => {
    mockFilms.mockResolvedValue({ count: 1, films: [film()] });

    const result = await loadCatalogTab({
      entityType: "performer",
      boxes,
      boxStashIds: { "https://a/graphql": "P1" },
    });

    expect(mockFilms).toHaveBeenCalledWith({
      endpoint: "https://a/graphql",
      performer: "P1",
      missingOnly: true,
      limit: 1000,
    });
    expect(result.count).toBe(1);
    expect(result.perBox).toEqual({ "https://a/graphql": 1 });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.boxName).toBe("StashDB");
    expect(result.items[0]?.images).toEqual([
      { url: "https://img/1.jpg", type: "image" },
    ]);
    // The film's own state and sources travel with the item.
    expect(result.items[0]?.state).toBe("none");
    expect(result.items[0]?.sources).toEqual([
      { endpoint: "https://a/graphql", id: "s1" },
    ]);
  });

  it("uses the studio criterion for a studio page", async () => {
    mockFilms.mockResolvedValue({ count: 0, films: [] });

    await loadCatalogTab({
      entityType: "studio",
      boxes,
      boxStashIds: { "https://a/graphql": "S1" },
    });

    expect(mockFilms).toHaveBeenCalledWith(
      expect.objectContaining({ studio: "S1" })
    );
  });

  it("merges several sources", async () => {
    mockFilms
      .mockResolvedValueOnce({
        count: 2,
        films: [film(), film({ id: "s2" })],
      })
      .mockResolvedValueOnce({
        count: 1,
        films: [film({ id: "s3" })],
      });

    const result = await loadCatalogTab({
      entityType: "performer",
      boxes: [boxes[0]!, boxes[1]!],
      boxStashIds: {
        "https://a/graphql": "P1",
        "https://b/graphql": "P2",
      },
    });

    expect(mockFilms).toHaveBeenCalledTimes(2);
    expect(result.count).toBe(3);
    expect(result.items.map((item) => item.scene.id)).toEqual([
      "s1",
      "s2",
      "s3",
    ]);
  });

  it("is empty when no source has an id", async () => {
    const result = await loadCatalogTab({
      entityType: "performer",
      boxes,
      boxStashIds: {},
    });
    expect(result.items).toEqual([]);
    expect(mockFilms).not.toHaveBeenCalled();
  });
});
