import { describe, expect, it } from "vitest";
import {
  filterIds,
  tpdbBatchPath,
  tpdbImgUrl,
  tpdbPagePaths,
  tpdbResult,
  tpdbScene,
  tpdbSitePath,
  tpdbStampStudio,
} from "../../src/api/tpdb-map";

describe("tpdbImgUrl", () => {
  it("takes a string as it is", () => {
    expect(tpdbImgUrl("https://cdn/x.jpg")).toBe("https://cdn/x.jpg");
  });

  it("picks the largest object form first", () => {
    expect(
      tpdbImgUrl({ full: "full.jpg", large: "large.jpg", small: "small.jpg" })
    ).toBe("full.jpg");
    expect(tpdbImgUrl({ medium: "medium.jpg", small: "small.jpg" })).toBe(
      "medium.jpg"
    );
  });

  it("is empty for nothing", () => {
    expect(tpdbImgUrl(null)).toBe("");
    expect(tpdbImgUrl({})).toBe("");
  });
});

describe("tpdbScene", () => {
  it("maps the fields a box scene has", () => {
    const scene = tpdbScene({
      id: 123,
      title: "Test Scene",
      sku: "ABC-001",
      description: "Details",
      date: "2026-10-01",
      duration: 1800,
      url: "https://tpdb/scene",
      site: { uuid: "site-uuid", name: "Test Site" },
      links: ["https://tpdb/scene", "https://other/scene"],
    });

    expect(scene).toMatchObject({
      id: "123",
      title: "Test Scene",
      code: "ABC-001",
      details: "Details",
      release_date: "2026-10-01",
      duration: 1800,
      studio: { id: "site-uuid", name: "Test Site" },
    });
    // The duplicate link is dropped, the site name is attached to both.
    expect(scene?.urls).toEqual([
      { url: "https://tpdb/scene", site: { name: "Test Site" } },
      { url: "https://other/scene", site: { name: "Test Site" } },
    ]);
  });

  it("prefers sku over external_id", () => {
    expect(tpdbScene({ sku: "SKU", external_id: "EXT" })?.code).toBe("SKU");
    expect(tpdbScene({ external_id: "EXT" })?.code).toBe("EXT");
  });

  it("falls back from uuid to the integer site id", () => {
    expect(tpdbScene({ site: { id: 7, name: "S" } })?.studio).toEqual({
      id: "7",
      name: "S",
    });
  });

  it("keeps the image order and drops duplicates", () => {
    const scene = tpdbScene({
      background: { full: "bg.jpg" },
      poster: "poster.jpg",
      image: "poster.jpg",
      back_image: "back.jpg",
    });
    expect(scene?.images).toEqual([
      { url: "bg.jpg" },
      { url: "poster.jpg" },
      { url: "back.jpg" },
    ]);
  });

  it("uses the parent record's id for a performer", () => {
    const scene = tpdbScene({
      performers: [
        {
          id: 99,
          name: "Site Performer",
          image: "site.jpg",
          parent: { id: 1, name: "Parent Performer" },
        },
      ],
    });

    expect(scene?.performers[0]).toEqual({
      as: "Site Performer",
      performer: {
        id: "1",
        name: "Site Performer",
        images: [{ url: "site.jpg" }],
      },
    });
  });

  it("falls back to the parent's face when the site record has none", () => {
    const scene = tpdbScene({
      performers: [{ id: 99, parent: { id: 1, face: "parent.jpg" } }],
    });
    expect(scene?.performers[0]?.performer.images).toEqual([
      { url: "parent.jpg" },
    ]);
  });

  it("maps tags with uuid or id", () => {
    const scene = tpdbScene({
      tags: [
        { uuid: "t-uuid", name: "One" },
        { id: 2, name: "Two" },
      ],
    });
    expect(scene?.tags).toEqual([
      { id: "t-uuid", name: "One" },
      { id: "2", name: "Two" },
    ]);
  });

  it("returns defaults for a sparse record", () => {
    expect(tpdbScene({ id: 1 })).toMatchObject({
      title: "",
      code: "",
      details: "",
      release_date: "",
      duration: 0,
      urls: [],
      studio: null,
      performers: [],
      tags: [],
      images: [],
    });
  });

  it("returns null for nothing", () => {
    expect(tpdbScene(null)).toBeNull();
  });
});

describe("tpdbResult", () => {
  it("reads the total and the last page", () => {
    const result = tpdbResult(
      {
        data: [{ id: 1 }, { id: 2 }],
        meta: { total: 50, current_page: 1, last_page: 3 },
      },
      false
    );
    expect(result.count).toBe(50);
    expect(result.scenes).toHaveLength(2);
    expect(result.hasMore).toBe(true);
  });

  it("reverses the rows when asked", () => {
    const result = tpdbResult({ data: [{ id: 1 }, { id: 2 }] }, true);
    expect(result.scenes.map((scene) => scene.id)).toEqual(["2", "1"]);
  });

  it("uses the row count when there is no total", () => {
    expect(tpdbResult({ data: [{ id: 1 }] }, false).count).toBe(1);
    expect(tpdbResult({ data: [] }, false).hasMore).toBe(false);
  });
});

describe("tpdbStampStudio", () => {
  it("puts the scenes back under the queried studio", () => {
    const result = tpdbResult(
      {
        data: [
          { id: 1, site: { uuid: "child", name: "Child" } },
          { id: 2, site: null },
        ],
      },
      false
    );
    tpdbStampStudio(result, "parent-uuid");
    expect(result.scenes[0]?.studio).toEqual({
      id: "parent-uuid",
      name: "Child",
    });
    expect(result.scenes[1]?.studio).toBeNull();
  });

  it("leaves the result alone without a uuid", () => {
    const result = tpdbResult(
      { data: [{ id: 1, site: { uuid: "c" } }] },
      false
    );
    expect(tpdbStampStudio(result, "")).toBe(result);
    expect(result.scenes[0]?.studio?.id).toBe("c");
  });
});

describe("paths", () => {
  it("uses the single-valued site path with the hierarchy", () => {
    expect(tpdbSitePath(5502, 100, 2)).toBe(
      "/scenes?site_id=5502&site_operation=Site%2FParent&per_page=100&page=2&orderBy=recently_released"
    );
  });

  it("adds the date filter when there is a cutoff", () => {
    expect(tpdbSitePath(1, 10, 1, "2026-10-01")).toContain(
      "date=2026-10-01&date_operation=%3E"
    );
  });

  it("uses deepObject keys for performers, not values", () => {
    const path = tpdbBatchPath("performer", [11, 22], 100, 1);
    expect(path).toContain("performers[11]=x&performers[22]=x");
    expect(path).not.toContain("performers[]=");
  });

  it("uses sites[] for the batch form", () => {
    expect(tpdbBatchPath("studio", [3], 10, 1)).toContain("sites[3]=x");
  });

  it("gives performers one path and studios one each", () => {
    expect(tpdbPagePaths("performer", [1, 2], 10, 1)).toHaveLength(1);
    expect(tpdbPagePaths("studio", [1, 2], 10, 1)).toHaveLength(2);
  });
});

describe("filterIds", () => {
  it("reads an array, a string or nothing", () => {
    expect(filterIds({ value: [1, "2"] })).toEqual(["1", "2"]);
    expect(filterIds({ value: "7" })).toEqual(["7"]);
    expect(filterIds({ value: "" })).toEqual([]);
    expect(filterIds(null)).toEqual([]);
  });
});
