// @vitest-environment jsdom
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { render } from "@testing-library/react";
import { StudioPage } from "@/native/components/Studios/StudioPage";
import { SourceCloud } from "@/ui/source/source-cloud";

afterEach(cleanup);

const ENDPOINT = "https://stashdb.org/graphql";

describe("StudioPage", () => {
  it("renders Stash's studio header, aliases and details panel", () => {
    const { container } = render(
      React.createElement(StudioPage, {
        endpoint: ENDPOINT,
        profile: {
          name: "Test Studio",
          image: "https://example.test/logo.png",
          aliases: ["One", "Two"],
          details: "A studio.",
          urls: ["https://studio.example/"],
          parent: { id: "parent-1", name: "Parent Studio", boxId: "parent-1" },
          tags: [{ id: "t1", name: "Tag One" }],
          stashIds: [
            {
              endpoint: ENDPOINT,
              stash_id: "studio-1",
              name: "StashDB",
            },
          ],
        },
      })
    );
    expect(container.querySelector("#studio-page")).not.toBeNull();
    expect(container.querySelector(".detail-header")).not.toBeNull();
    expect(container.querySelector("img.logo")).not.toBeNull();
    expect(container.querySelector(".studio-name")?.textContent).toBe(
      "Test Studio"
    );
    expect(container.querySelector(".alias-head")?.textContent).toBe(
      "One, Two"
    );
    expect(
      container.querySelector(".detail-item.details .detail-item-value")
        ?.textContent
    ).toBe("A studio.");
    expect(
      container.querySelector(".detail-item.urls a")?.getAttribute("href")
    ).toBe("https://studio.example/");
    // The parent opens the plugin's own studio page.
    const parent = container.querySelector(
      ".detail-item.parent_studios a"
    ) as HTMLAnchorElement | null;
    expect(parent?.textContent).toBe("Parent Studio");
    expect(parent?.getAttribute("href")).toBe(
      "/plugins/stashDiscoverLite/studio/parent-1?endpoint=https%3A%2F%2Fstashdb.org%2Fgraphql"
    );
    expect(container.querySelector(".detail-item.tags a")?.textContent).toBe(
      "Tag One"
    );
    const pill = container.querySelector(".stash-id-pill");
    expect(pill?.querySelector("span")?.textContent).toBe("StashDB");
    expect(pill?.querySelector("a")?.getAttribute("href")).toBe(
      "https://stashdb.org/studios/studio-1"
    );
  });

  it("marks a studio that is only on the source", () => {
    const { container } = render(
      React.createElement(StudioPage, {
        profile: { name: "A" },
        sourceOnly: true,
        sourceMarker: React.createElement(SourceCloud),
      })
    );
    expect(container.querySelector(".sdl-title-cloud")).not.toBeNull();
  });

  it("falls back to Stash's page when the parent has no box id", () => {
    // A local record whose parent is not linked to this source has only a
    // Stash id; the plugin page would have nothing to look up.
    const { container } = render(
      React.createElement(StudioPage, {
        endpoint: ENDPOINT,
        profile: {
          name: "Child",
          parent: { id: "5", name: "Parent" },
        },
      })
    );
    expect(
      container
        .querySelector(".detail-item.parent_studios a")
        ?.getAttribute("href")
    ).toBe("/studios/5");
  });

  it("expands and collapses the header", async () => {
    const { container } = render(
      React.createElement(StudioPage, { profile: { name: "A" } })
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

  it("leaves facts out when the profile has none", () => {
    const { container } = render(
      React.createElement(StudioPage, { profile: { name: "A" } })
    );
    // The logo is never absent: Stash's default stands in for a missing one.
    expect(container.querySelector("img.logo")?.getAttribute("src")).toContain(
      "studio.svg"
    );
    expect(container.querySelector(".alias-head")).toBeNull();
    expect(container.querySelector(".detail-item.details")).toBeNull();
    expect(container.querySelector(".detail-item.urls")).toBeNull();
    expect(container.querySelector(".detail-item.parent_studios")).toBeNull();
    expect(container.querySelector(".detail-item.tags")).toBeNull();
    expect(container.querySelector(".stash-id-pill")).toBeNull();
  });
});
