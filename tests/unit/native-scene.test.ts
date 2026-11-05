import { describe, expect, it } from "vitest";
import type { BoxScene } from "../../src/api/box-types";
import { toNativeScene } from "../../src/data/native-scene";

function scene(overrides: Partial<BoxScene> = {}): BoxScene {
  return {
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
      { as: "", performer: { id: "", name: "Broken", images: [] } },
    ],
    tags: [{ id: "t1", name: "Tag" }],
    images: [{ url: "https://img/cover.jpg" }],
    ...overrides,
  };
}

describe("toNativeScene", () => {
  it("maps the fields SceneCard reads", () => {
    expect(toNativeScene({ scene: scene(), endpoint: "https://box" })).toEqual({
      id: "s1",
      title: "Title",
      code: "ABC-001",
      date: "2024-01-01",
      details: "details",
      duration: 3600,
      rating100: null,
      o_counter: 0,
      organized: false,
      studio: { id: "st1", name: "Studio", image_path: "" },
      performers: [
        {
          id: "p1",
          name: "A",
          image_path: "https://img/a.jpg",
          disambiguation: null,
          gender: null,
        },
      ],
      tags: [{ id: "t1", name: "Tag" }],
      files: [],
      paths: {
        screenshot: "https://img/cover.jpg",
        preview: "",
        stream: "",
        vtt: "",
      },
      scene_markers: [],
      groups: [],
      galleries: [],
    });
  });

  it("prefers the item's images for the cover", () => {
    expect(
      toNativeScene({
        scene: scene(),
        images: [{ url: "https://img/item.jpg" }],
      }).paths.screenshot
    ).toBe("https://img/item.jpg");
  });

  it("keeps a scene without a studio or cover", () => {
    const native = toNativeScene({
      scene: scene({ studio: null, images: [] }),
    });
    expect(native.studio).toBeNull();
    expect(native.paths.screenshot).toBe("");
  });
});
