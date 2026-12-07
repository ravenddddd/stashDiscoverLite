import { describe, expect, it } from "vitest";

import { groupSceneUrls } from "@/features/dialog/details/link-groups";

describe("scene link groups", () => {
  it("groups by category and orders the groups by sort order", () => {
    const groups = groupSceneUrls(
      [
        {
          url: "https://r18.test/a",
          site: {
            name: "R18.dev",
            category: { name: "Third-party databases", sort_order: 5 },
          },
        },
        {
          url: "https://attackers.test/a",
          site: {
            name: "Attackers",
            category: { name: "Primary sources", sort_order: 0 },
          },
        },
        {
          url: "https://dmm.test/a",
          site: {
            name: "DMM/FANZA",
            category: { name: "Content distribution platforms", sort_order: 2 },
          },
        },
      ],
      "Other"
    );

    expect(groups.map((group) => group.name)).toEqual([
      "Primary sources",
      "Content distribution platforms",
      "Third-party databases",
    ]);
    expect(groups[0]?.items[0]?.site).toBe("Attackers");
  });

  it("keeps one item per URL in the box's order", () => {
    const groups = groupSceneUrls(
      [
        {
          url: "https://dmm.test/1",
          site: {
            name: "DMM/FANZA",
            category: { name: "Distribution", sort_order: 1 },
          },
        },
        {
          url: "https://dmm.test/2",
          site: {
            name: "DMM/FANZA",
            category: { name: "Distribution", sort_order: 1 },
          },
        },
      ],
      "Other"
    );

    expect(groups).toHaveLength(1);
    expect(groups[0]?.items.map((item) => item.url)).toEqual([
      "https://dmm.test/1",
      "https://dmm.test/2",
    ]);
  });

  it("falls back to the other label and the host name", () => {
    const groups = groupSceneUrls(
      [{ url: "https://example.test/a", site: { name: "" } }],
      "Other"
    );

    expect(groups[0]?.name).toBe("Other");
    expect(groups[0]?.items[0]?.site).toBe("example.test");
  });

  it("ignores entries without a URL", () => {
    expect(groupSceneUrls([{ url: "" }], "Other")).toEqual([]);
    expect(groupSceneUrls(null, "Other")).toEqual([]);
  });
});
