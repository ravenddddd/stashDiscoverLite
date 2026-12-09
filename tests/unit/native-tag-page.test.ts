// @vitest-environment jsdom
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { render } from "@testing-library/react";
import { TagPage } from "@/native/components/Tags/TagPage";
import { SourceCloud } from "@/ui/source/source-cloud";

afterEach(cleanup);

describe("TagPage", () => {
  it("renders Stash's tag header, aliases and details panel", () => {
    const { container } = render(
      React.createElement(TagPage, {
        profile: {
          name: "Test Tag",
          description: "A tag.",
          aliases: ["One", "Two"],
          parents: [{ id: "p1", name: "Parent Tag" }],
          children: [{ id: "c1", name: "Child Tag" }],
          stashIds: [
            {
              endpoint: "https://stashdb.org/graphql",
              stash_id: "tag-1",
              name: "StashDB",
            },
          ],
        },
      })
    );
    expect(container.querySelector("#tag-page")).not.toBeNull();
    expect(container.querySelector(".tag-name")?.textContent).toBe("Test Tag");
    expect(container.querySelector(".alias-head")?.textContent).toBe(
      "One, Two"
    );
    expect(
      container.querySelector(".detail-item.description .detail-item-value")
        ?.textContent
    ).toBe("A tag.");
    // A local tag's relatives open Stash's own tag pages.
    expect(
      container
        .querySelector(".detail-item.parent_tags a")
        ?.getAttribute("href")
    ).toBe("/tags/p1");
    expect(
      container.querySelector(".detail-item.sub_tags a")?.getAttribute("href")
    ).toBe("/tags/c1");
    const pill = container.querySelector(".stash-id-pill");
    expect(pill?.querySelector("span")?.textContent).toBe("StashDB");
    expect(pill?.querySelector("a")?.getAttribute("href")).toBe(
      "https://stashdb.org/tags/tag-1"
    );
  });

  it("expands and collapses the header", async () => {
    const { container } = render(
      React.createElement(TagPage, { profile: { name: "A" } })
    );
    expect(container.querySelector(".detail-header.full-width")).not.toBeNull();
    const button = container.querySelector(
      ".detail-expand-collapse .btn"
    ) as HTMLButtonElement;
    await act(async () => {
      button.click();
    });
    expect(container.querySelector(".detail-header.collapsed")).not.toBeNull();
  });

  it("opens a relative on the plugin page when its box id is known", () => {
    const { container } = render(
      React.createElement(TagPage, {
        endpoint: "https://stashdb.org/graphql",
        profile: {
          name: "Child",
          parents: [{ id: "p1", name: "Parent", boxId: "box-p1" }],
        },
      })
    );
    expect(
      container
        .querySelector(".detail-item.parent_tags a")
        ?.getAttribute("href")
    ).toBe(
      "/plugins/stashDiscoverLite/tag/box-p1?endpoint=https%3A%2F%2Fstashdb.org%2Fgraphql"
    );
  });

  it("marks a tag that is only on the source", () => {
    const { container } = render(
      React.createElement(TagPage, {
        profile: { name: "A" },
        sourceOnly: true,
        sourceMarker: React.createElement(SourceCloud),
      })
    );
    expect(container.querySelector(".sdl-title-cloud")).not.toBeNull();
  });

  it("leaves facts out when the profile has none", () => {
    const { container } = render(
      React.createElement(TagPage, { profile: { name: "A" } })
    );
    // The logo is never absent: Stash's default tag glyph stands in.
    expect(container.querySelector("img.logo")?.getAttribute("src")).toContain(
      "tag.svg"
    );
    expect(container.querySelector(".alias-head")).toBeNull();
    expect(container.querySelector(".detail-item.description")).toBeNull();
    expect(container.querySelector(".detail-item.parent_tags")).toBeNull();
    expect(container.querySelector(".detail-item.sub_tags")).toBeNull();
    expect(container.querySelector(".stash-id-pill")).toBeNull();
  });
});
