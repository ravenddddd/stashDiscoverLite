// @vitest-environment jsdom
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { render } from "@testing-library/react";
import { PerformerPage } from "@/native/components/Performers/PerformerPage";
import { SourceCloud } from "@/ui/source/source-cloud";

afterEach(cleanup);

describe("PerformerPage", () => {
  it("renders Stash's detail header, aliases and fields", () => {
    const { container } = render(
      React.createElement(PerformerPage, {
        profile: {
          name: "A",
          image: "a.jpg",
          gender: "FEMALE",
          birthDate: "1990-05-01",
          country: "JP",
          aliases: ["one", "two"],
          stashIds: [
            {
              endpoint: "https://javstash.org/graphql",
              stash_id: "abc",
              name: "JavStash",
            },
          ],
        },
      })
    );
    expect(container.querySelector(".detail-header")).not.toBeNull();
    expect(container.querySelector("img.performer")).not.toBeNull();
    expect(container.querySelector(".performer-name")?.textContent).toBe("A");
    expect(container.querySelector(".alias-head")?.textContent).toBe(
      "one, two"
    );
    expect(container.querySelector(".detail-item.gender")).not.toBeNull();
    // The name follows the platform locale; the flag is stable.
    expect(
      container.querySelector(".detail-item.country .detail-item-value")
        ?.textContent
    ).toBeTruthy();
    expect(container.querySelector(".fi-jp")).not.toBeNull();
    const pill = container.querySelector(".stash-id-pill");
    expect(pill?.querySelector("span")?.textContent).toBe("JavStash");
    expect(pill?.querySelector("a")?.getAttribute("href")).toBe(
      "https://javstash.org/performers/abc"
    );
  });

  it("expands and collapses the header", async () => {
    const { container } = render(
      React.createElement(PerformerPage, { profile: { name: "A" } })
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

  it("marks a performer who is only on the source", () => {
    const { container } = render(
      React.createElement(PerformerPage, {
        profile: { name: "A" },
        sourceOnly: true,
        sourceMarker: React.createElement(SourceCloud),
      })
    );
    expect(container.querySelector(".sdl-title-cloud")).not.toBeNull();
    expect(
      container.querySelector(".sdl-title-cloud")?.getAttribute("title")
    ).toBe("Not in library");
  });

  it("leaves the marker off a performer in the library", () => {
    const { container } = render(
      React.createElement(PerformerPage, { profile: { name: "A" } })
    );
    expect(container.querySelector(".sdl-title-cloud")).toBeNull();
  });

  it("uses Stash's default picture when the profile has none", () => {
    const { container } = render(
      React.createElement(PerformerPage, { profile: { name: "A" } })
    );
    expect(
      container.querySelector("img.performer")?.getAttribute("src")
    ).toContain("performer.svg");
  });

  it("leaves facts out when the profile has none", () => {
    const { container } = render(
      React.createElement(PerformerPage, {
        profile: { name: "A" },
      })
    );
    expect(container.querySelector(".detail-item.gender")).toBeNull();
    expect(container.querySelector(".detail-item.country")).toBeNull();
    expect(container.querySelector(".alias-head")).toBeNull();
  });
});
