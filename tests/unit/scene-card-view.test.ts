import { describe, expect, it } from "vitest";
import type { BoxScene } from "@/api/box-types";
import { buildSceneCardView } from "@/ui/scene-card-view";

function scene(overrides: Partial<BoxScene> = {}): BoxScene {
  return {
    id: "s1",
    title: "Title",
    code: "ABC-001",
    details: "details",
    release_date: "2024-01-01",
    duration: 3661,
    urls: [],
    studio: { id: "st", name: "Studio" },
    performers: [
      {
        as: "",
        performer: {
          id: "p1",
          name: "A",
          images: [{ url: "https://img/a.jpg" }],
        },
      },
      { as: "", performer: { id: "p2", name: "B", images: [] } },
    ],
    tags: [{ id: "t1", name: "Tag" }],
    images: [{ url: "https://img/1.jpg" }],
    ...overrides,
  };
}

const context = {
  zoom: 2,
  sourceCount: 1,
  showIgnored: false,
  ignored: false,
  today: "2026-01-01",
};

describe("buildSceneCardView", () => {
  it("maps the card's fields", () => {
    expect(
      buildSceneCardView({ scene: scene(), boxName: "Box" }, context)
    ).toEqual({
      zoom: 2,
      title: "Title",
      code: "ABC-001",
      date: "2024-01-01",
      details: "details",
      studio: "Studio",
      studioId: "st",
      studioImage: "",
      duration: "1:01:01",
      performers: [
        { id: "p1", name: "A", image: "https://img/a.jpg" },
        { id: "p2", name: "B", image: "" },
      ],
      tags: [{ id: "t1", name: "Tag" }],
      images: ["https://img/1.jpg"],
      boxBadge: "",
      ignoredBadge: false,
      decision: null,
      previewBadge: false,
    });
  });

  it("falls back from title to code and leaves the rest to the component", () => {
    const view = buildSceneCardView(
      { scene: scene({ title: "", code: "ABC-002" }) },
      context
    );
    expect(view.title).toBe("ABC-002");
    expect(view.images).toEqual(["https://img/1.jpg"]);
  });

  it("leaves the title empty when both are missing", () => {
    expect(
      buildSceneCardView({ scene: scene({ title: "", code: "" }) }, context)
        .title
    ).toBe("");
  });

  it("shows the source pill only with several sources", () => {
    expect(
      buildSceneCardView(
        { scene: scene(), boxName: "Box" },
        {
          ...context,
          sourceCount: 2,
        }
      ).boxBadge
    ).toBe("Box");
  });

  it("marks a future release as a preview", () => {
    expect(
      buildSceneCardView(
        { scene: scene({ release_date: "2026-01-02" }) },
        context
      ).previewBadge
    ).toBe(true);
    expect(
      buildSceneCardView(
        { scene: scene({ release_date: "2026-01-01" }) },
        context
      ).previewBadge
    ).toBe(false);
  });

  it("marks the ignored badge only while ignored scenes are shown", () => {
    const view = buildSceneCardView(
      { scene: scene() },
      { ...context, showIgnored: true, ignored: true }
    );
    expect(view.ignoredBadge).toBe(true);
  });
});
