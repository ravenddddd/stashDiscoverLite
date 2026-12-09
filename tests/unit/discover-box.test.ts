import { describe, expect, it } from "vitest";
import { type Box, shapeBoxItem } from "@/features/core/data/box";

const box: Box = {
  endpoint: "https://javstash.org/graphql",
  name: "JavStash",
  host: "javstash.org",
};

describe("shapeBoxItem", () => {
  it("keeps the box, the marker and the images", () => {
    const item = shapeBoxItem(box, { id: "s1", images: [{ url: "a" }] });
    expect(item).toMatchObject({
      endpoint: "https://javstash.org/graphql",
      boxName: "JavStash",
      fromDiscover: true,
      box: { name: "JavStash", endpoint: "https://javstash.org/graphql" },
      images: [{ url: "a" }],
    });
  });

  it("answers a scene without images with an empty list", () => {
    expect(shapeBoxItem(box, { id: "s1" }).images).toEqual([]);
  });
});
