import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/api/catalog", () => ({ catalogStream: vi.fn() }));

import { catalogStream } from "@/api/catalog";
import {
  catalogDetailToScene,
  catalogRowToScene,
  loadCatalogTabPage,
} from "@/features/tab/data/catalog-tab";
import type { CatalogListRow, CatalogSceneRow } from "@/data/catalog-rows";

const mockStream = vi.mocked(catalogStream);

const BOX = {
  endpoint: "https://stashdb.org/graphql",
  name: "StashDB",
  host: "stashdb.org",
  apiKey: "",
};

/** The card projection: what `catalog.scenes` sends. */
function listRow(overrides: Partial<CatalogListRow> = {}): CatalogListRow {
  return {
    endpoint: BOX.endpoint,
    id: "s1",
    key: `${BOX.endpoint}:s1`,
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

beforeEach(() => mockStream.mockReset());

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
      studio: { id: "st1", name: "Studio", image: "", image_local: "" },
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
});

describe("catalogDetailToScene", () => {
  it("keeps the production fields and the URL list", () => {
    const scene = catalogDetailToScene(row());
    expect(scene.production_date).toBe("2023-12-01");
    expect(scene.director).toBe("Director");
    expect(scene.urls).toEqual([
      {
        url: "https://example/1",
        site: {
          name: "",
          icon: "",
          category: null,
          icon_local: "",
        },
      },
    ]);
  });
});

describe("loadCatalogTabPage", () => {
  it("asks for the entity stream with the ownership and ignore filters", async () => {
    mockStream.mockResolvedValue({
      endpoint: BOX.endpoint,
      stream: "entity:performer:p1",
      scenes: [listRow()],
      count: 1,
      hidden_ignored: 2,
      total: 120,
      released_total: 110,
      pages: 1,
      stored: 100,
      fetched_at: 1,
      complete: false,
      refreshed: false,
    });
    const page = await loadCatalogTabPage({
      box: BOX,
      entityType: "performer",
      stashIds: ["p1"],
      offset: 0,
      limit: 40,
      sceneState: "normal",
      releasedOnly: true,
      cacheOnly: false,
    });
    expect(mockStream).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: BOX.endpoint,
        stream: "entity:performer:p1",
        missingOnly: true,
      })
    );
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.key).toBe(`${BOX.endpoint}:s1`);
    expect(page.items[0]?.boxName).toBe("StashDB");
    expect(page.total).toBe(120);
    expect(page.complete).toBe(false);
  });

  it("forwards the quick flag to the store read", async () => {
    mockStream.mockResolvedValue({
      endpoint: BOX.endpoint,
      stream: "entity:performer:p1",
      scenes: [listRow()],
      count: 1,
      hidden_ignored: 0,
      total: 120,
      released_total: null,
      pages: 1,
      stored: 40,
      fetched_at: 1,
      complete: false,
      refreshed: false,
    });
    await loadCatalogTabPage({
      box: BOX,
      entityType: "performer",
      stashIds: ["p1"],
      offset: 0,
      limit: 40,
      sceneState: "normal",
      releasedOnly: true,
      cacheOnly: false,
      quick: true,
    });
    expect(mockStream).toHaveBeenCalledWith(
      expect.objectContaining({ quick: true })
    );
  });

  it("reads a multi-id entity as one sorted stream and one owned count", async () => {
    mockStream.mockResolvedValue({
      endpoint: BOX.endpoint,
      stream: "entity:tag:t1,t2",
      scenes: [],
      count: 0,
      hidden_ignored: 0,
      total: 0,
      released_total: null,
      pages: 0,
      stored: 0,
      rows: 0,
      fetched_at: 0,
      complete: false,
      refreshed: false,
    });
    await loadCatalogTabPage({
      box: BOX,
      entityType: "tag",
      stashIds: ["t2", "t1"],
      offset: 0,
      limit: 40,
      sceneState: "normal",
      releasedOnly: true,
      cacheOnly: false,
    });
    expect(mockStream).toHaveBeenCalledWith(
      expect.objectContaining({
        stream: "entity:tag:t1,t2",
        ownedEntity: { kind: "tag", boxIds: ["t2", "t1"] },
      })
    );
  });

  it("forwards the caller's criteria as given", async () => {
    mockStream.mockResolvedValue({
      endpoint: BOX.endpoint,
      stream: "entity:performer:p1",
      scenes: [],
      count: 0,
      hidden_ignored: 0,
      total: 0,
      released_total: null,
      pages: 0,
      stored: 0,
      fetched_at: 0,
      complete: false,
      refreshed: false,
    });
    await loadCatalogTabPage({
      box: BOX,
      entityType: "performer",
      stashIds: ["p1"],
      offset: 0,
      limit: 40,
      sceneState: "normal",
      releasedOnly: false,
      cacheOnly: false,
      criteria: {
        released: {
          value: ["released", "upcoming"],
          modifier: "INCLUDES",
        },
        scene_state: { value: ["normal"], modifier: "INCLUDES" },
      },
    });
    expect(mockStream).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: {
          released: {
            value: ["released", "upcoming"],
            modifier: "INCLUDES",
          },
          scene_state: { value: ["normal"], modifier: "INCLUDES" },
        },
      })
    );
  });

  it("forwards a cache-only criterion", async () => {
    mockStream.mockResolvedValue({
      endpoint: BOX.endpoint,
      stream: "entity:performer:p1",
      scenes: [],
      count: 0,
      hidden_ignored: 0,
      total: 0,
      released_total: null,
      pages: 0,
      stored: 0,
      fetched_at: 0,
      complete: false,
      refreshed: false,
    });
    await loadCatalogTabPage({
      box: BOX,
      entityType: "performer",
      stashIds: ["p1"],
      offset: 0,
      limit: 40,
      sceneState: "normal",
      releasedOnly: true,
      cacheOnly: true,
      criteria: {
        cache: { value: ["cached"], modifier: "INCLUDES" },
      },
    });
    expect(mockStream).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: {
          cache: { value: ["cached"], modifier: "INCLUDES" },
        },
      })
    );
  });

  it("names the studio stream for a studio entity", async () => {
    mockStream.mockResolvedValue({
      endpoint: BOX.endpoint,
      stream: "entity:studio:st1",
      scenes: [],
      count: 0,
      hidden_ignored: 0,
      total: 0,
      released_total: null,
      pages: 0,
      stored: 0,
      fetched_at: 0,
      complete: false,
      refreshed: false,
    });
    await loadCatalogTabPage({
      box: BOX,
      entityType: "studio",
      stashIds: ["st1"],
      offset: 0,
      limit: 40,
      sceneState: "ignored",
      releasedOnly: true,
      cacheOnly: false,
      criteria: {
        scene_state: { value: ["ignored"], modifier: "INCLUDES" },
      },
    });
    expect(mockStream).toHaveBeenCalledWith(
      expect.objectContaining({
        stream: "entity:studio:st1",
        criteria: {
          scene_state: { value: ["ignored"], modifier: "INCLUDES" },
        },
      })
    );
  });
});
