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
  showIgnored: false,
  ignored: false,
  today: "2026-01-01",
};

describe("buildSceneCardView", () => {
  it("maps the card's fields", () => {
    expect(buildSceneCardView({ scene: scene() }, context)).toEqual({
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
      owned: false,
      decision: null,
      previewBadge: false,
      ribbonKind: null,
      trendRank: null,
      trendTotal: null,
    });
  });

  it("lets an owned row outrank its raw decision", () => {
    const view = buildSceneCardView(
      { scene: scene() },
      { ...context, decision: "wanted", owned: true }
    );
    expect(view.owned).toBe(true);
    expect(view.decision).toBeNull();
  });

  it("keeps the stored ranking's place when the item has one", () => {
    const view = buildSceneCardView(
      { scene: scene(), trendRank: 12, trendTotal: 200 },
      context
    );
    expect(view.trendRank).toBe(12);
    expect(view.trendTotal).toBe(200);
  });

  it("has no ranking place when the item is not on the ranking", () => {
    expect(
      buildSceneCardView({ scene: scene() }, context).trendRank
    ).toBeNull();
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

  it("paints the first kind the reader's order allows", () => {
    const upcoming = { scene: scene({ release_date: "2026-01-02" }) };
    // Default order: a preview outranks a want.
    expect(
      buildSceneCardView(upcoming, { ...context, decision: "wanted" })
        .ribbonKind
    ).toBe("preview");
    // The reader's order puts want first.
    expect(
      buildSceneCardView(upcoming, {
        ...context,
        decision: "wanted",
        ribbon: ["wanted", "preview"],
      }).ribbonKind
    ).toBe("wanted");
  });

  it("skips a kind the reader switched off", () => {
    const upcoming = { scene: scene({ release_date: "2026-01-02" }) };
    expect(
      buildSceneCardView(upcoming, {
        ...context,
        decision: "ignored",
        ribbon: ["wanted"],
      }).ribbonKind
    ).toBeNull();
  });

  it("offers the ranking's place as a ribbon kind", () => {
    const ranked = { scene: scene(), trendRank: 12, trendTotal: 200 };
    // Nothing else applies, so the default order falls through to the rank.
    expect(buildSceneCardView(ranked, context).ribbonKind).toBe("rank");
    // A state outranks it in the default order.
    expect(
      buildSceneCardView(ranked, { ...context, decision: "wanted" }).ribbonKind
    ).toBe("wanted");
  });

  it("shows the library fact when no intention may wear the ribbon", () => {
    // Owned clears the decision, so the owned kind is what applies.
    expect(
      buildSceneCardView(
        { scene: scene({ release_date: "2026-01-02" }) },
        {
          ...context,
          decision: "wanted",
          owned: true,
          ribbon: ["owned"],
        }
      ).ribbonKind
    ).toBe("owned");
  });
});
