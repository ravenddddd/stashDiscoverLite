// @vitest-environment jsdom
/**
 * The performer card's status marks.
 *
 * Not in the library (cloud), followed (RSS) and ignored (struck eye) are
 * drawn in the card's count row, only when true. Two things are worth
 * pinning: the glyph each state wears (the whole meaning of the mark is that
 * glyph), and that every mark is wrapped — a bare `.btn` child would meet
 * Bootstrap's `.btn-group > .btn { flex: 1 1 auto }` and stretch across the
 * row.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { PerformerCard } from "@/native/components/Performers/PerformerCard";

beforeEach(() => {
  // The glyphs: jsdom has none of Stash's Font Awesome, so the two decisions
  // get a stub that reports which definition it was handed.
  const target = window as unknown as { PluginApi: Record<string, unknown> };
  target.PluginApi.libraries = {
    ...(target.PluginApi.libraries as Record<string, unknown> | undefined),
    FontAwesomeSolid: {
      faCloud: { iconName: "cloud" },
      faRss: { iconName: "rss" },
      faEyeSlash: { iconName: "eye-slash" },
    },
    ReactFontAwesome: {
      FontAwesomeIcon: (props: { icon?: { iconName?: string } }) =>
        React.createElement("svg", {
          "data-icon": String(props.icon?.iconName ?? ""),
        }),
    },
  };
});

afterEach(cleanup);

function card(props: Record<string, unknown>): HTMLElement {
  return render(
    React.createElement(PerformerCard, {
      performer: { name: "A", image: "a.jpg" },
      onOpen: () => undefined,
      ...props,
    })
  ).container;
}

function icons(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll(".card-popovers svg")).map(
    (svg) => svg.getAttribute("data-icon") ?? ""
  );
}

describe("PerformerCard's status marks", () => {
  it("shows the cloud for a performer the library does not have", () => {
    const container = card({ inLibrary: false });
    expect(icons(container)).toEqual(["cloud"]);
    // The row exists for the mark alone — no counts are needed.
    expect(container.querySelector(".card-popovers")).not.toBeNull();
  });

  it("shows the RSS glyph for a followed performer, and no cloud", () => {
    const container = card({ inLibrary: true, state: "subscribed" });
    expect(icons(container)).toEqual(["rss"]);
  });

  it("shows the struck eye for an ignored performer", () => {
    const container = card({ inLibrary: true, state: "ignored" });
    expect(icons(container)).toEqual(["eye-slash"]);
  });

  it("says nothing when it does not know", () => {
    const container = card({});
    expect(container.querySelector(".card-popovers")).toBeNull();
  });

  it("wraps every mark out of Bootstrap's flex stretch", () => {
    const row = card({ inLibrary: false }).querySelector(".card-popovers");
    const directButtons = Array.from(row?.children ?? []).filter((el) =>
      el.classList.contains("btn")
    );
    expect(directButtons).toHaveLength(0);
    expect(row?.querySelector(".sdl-performer-mark .btn")).not.toBeNull();
  });

  it("draws the state by the title too, where the scene dialog's cards have no count row", () => {
    const followed = card({ inLibrary: true, titleState: "subscribed" });
    expect(
      followed.querySelector(".sdl-title-cloud svg")?.getAttribute("data-icon")
    ).toBe("rss");
    const ignored = card({ inLibrary: true, titleState: "ignored" });
    expect(
      ignored.querySelector(".sdl-title-cloud svg")?.getAttribute("data-icon")
    ).toBe("eye-slash");
    // The title-only variant does not also grow a count row.
    expect(followed.querySelector(".card-popovers")).toBeNull();
  });

  it("hands the mark and the scene count to the caller's tooltip", () => {
    const labels: string[] = [];
    const container = card({
      inLibrary: false,
      sceneCount: 3,
      tip: (node: unknown, label: string) => {
        labels.push(label);
        return node;
      },
    });
    // The mark and the count both go through the wrapper, and neither keeps
    // a native title that would show a second tooltip.
    expect(labels).toHaveLength(2);
    expect(
      container.querySelector(".sdl-performer-mark .btn")?.getAttribute("title")
    ).toBeNull();
    expect(
      container.querySelector(".scene-count .btn")?.getAttribute("title")
    ).toBeNull();
  });
});
