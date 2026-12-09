// @vitest-environment jsdom
/**
 * The card's popover row is a `.btn-group`, and Bootstrap's
 * `.btn-group > .btn { flex: 1 1 auto }` only reaches *direct* button
 * children. Stash wraps each of its count buttons in a `HoverPopover` div, so
 * nothing in a native row is a direct `.btn`; a decision button added without
 * such a wrapper is, and the rule then stretches it across the whole row and
 * flings its glyph to the far edge. These tests pin the row's shape, because
 * jsdom cannot see the layout the rule causes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { SceneCard } from "@/ui/cards/scene-card";
import { buildSceneCardView } from "@/ui/cards/scene-card-view";

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setLocale("");
  installReactDom();
  // The glyphs: Stash's namespaces are absent in jsdom, so the two decisions
  // get a stub that reports which definition it was handed. That is the only
  // way a test can tell a star from an eye — the icon is an SVG, not text.
  const target = window as unknown as {
    PluginApi: Record<string, unknown>;
  };
  // Merge, never replace: `installNativeStubs` puts Stash's Bootstrap
  // components in the same namespace, and dropping them unmounts the card.
  target.PluginApi.libraries = {
    ...(target.PluginApi.libraries as Record<string, unknown> | undefined),
    FontAwesomeSolid: {
      faStar: { iconName: "star" },
      faEyeSlash: { iconName: "eye-slash" },
      faFire: { iconName: "fire" },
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

function view(
  decision: "wanted" | "ignored" | null,
  extra: { trendRank?: number; trendTotal?: number } = {}
) {
  return buildSceneCardView(
    {
      ...extra,
      scene: {
        id: "s1",
        title: "T",
        code: "ABC-001",
        details: "",
        release_date: "2024-01-01",
        duration: 3600,
        urls: [],
        studio: { id: "st", name: "Studio" },
        performers: [
          { as: "", performer: { id: "p1", name: "A", images: [] } },
        ],
        tags: [{ id: "t1", name: "Tag" }],
        images: [],
      },
    },
    {
      zoom: 0,
      showIgnored: true,
      ignored: false,
      decision,
      today: "2026-01-01",
    }
  );
}

function row(decision: "wanted" | "ignored" | null): HTMLElement | null {
  const container = render(
    React.createElement(SceneCard, {
      view: view(decision),
      endpoint: "https://box.test/graphql",
    })
  ).container;
  return container.querySelector<HTMLElement>(".card-popovers");
}

describe("the scene card's popover row", () => {
  it("keeps the decision button out of Bootstrap's flex stretch", () => {
    const popovers = row("wanted");
    expect(popovers).not.toBeNull();
    const button = popovers?.querySelector(".sdl-card-decision .btn");
    expect(button).not.toBeNull();
    // No direct `.btn` child anywhere in the row: that is exactly what keeps
    // `.btn-group > .btn { flex: 1 1 auto }` from stretching any of them.
    const directButtons = Array.from(popovers?.children ?? []).filter((el) =>
      el.classList.contains("btn")
    );
    expect(directButtons).toHaveLength(0);
  });

  it("draws the glyph the toolbar and the footer draw: a star, not an eye", () => {
    // "Wanted" is a star everywhere else; the struck eye means "ignored". An
    // eye for a wanted scene reads as "normal", which is the one thing it is
    // not.
    const wanted = row("wanted");
    expect(
      wanted
        ?.querySelector(".sdl-card-decision .btn")
        ?.getAttribute("aria-label")
    ).toBe("Wanted");
    expect(
      wanted?.querySelector(".sdl-card-decision svg")?.getAttribute("data-icon")
    ).toBe("star");

    const ignored = row("ignored");
    expect(
      ignored
        ?.querySelector(".sdl-card-decision .btn")
        ?.getAttribute("aria-label")
    ).toBe("Ignored");
    expect(
      ignored
        ?.querySelector(".sdl-card-decision svg")
        ?.getAttribute("data-icon")
    ).toBe("eye-slash");
  });

  it("leaves the row untouched when there is no decision", () => {
    const popovers = row(null);
    expect(popovers).not.toBeNull();
    expect(popovers?.querySelector(".sdl-card-decision")).toBeNull();
  });

  it("names the unreleased mark with a tooltip", () => {
    const container = render(
      React.createElement(SceneCard, {
        view: buildSceneCardView(
          {
            scene: {
              id: "s2",
              title: "T",
              code: "",
              details: "",
              release_date: "2026-12-01",
              duration: 3600,
              urls: [],
              studio: { id: "st", name: "Studio" },
              performers: [],
              tags: [],
              images: [],
            },
          },
          { zoom: 0, showIgnored: false, ignored: false, today: "2026-01-01" }
        ),
        endpoint: "https://box.test/graphql",
      })
    ).container;
    const mark = container.querySelector(".sdl-card-decision");
    expect(mark).not.toBeNull();
    // jsdom has no fine pointer, so Tip falls back to the title attribute.
    expect(mark?.querySelector("button")?.getAttribute("title")).toBe(
      "Unreleased"
    );
  });

  it("shows the stored ranking's place on any card", () => {
    const container = render(
      React.createElement(SceneCard, {
        view: view(null, { trendRank: 12, trendTotal: 200 }),
        endpoint: "https://box.test/graphql",
      })
    ).container;
    const mark = container.querySelector(".sdl-card-trend");
    expect(mark).not.toBeNull();
    const button = mark?.querySelector("button");
    expect(button?.getAttribute("aria-label")).toBe("Trending rank 12 / 200");
    expect(button?.querySelector("svg")?.getAttribute("data-icon")).toBe(
      "fire"
    );
  });

  it("draws no flame for a scene outside the ranking", () => {
    const container = render(
      React.createElement(SceneCard, {
        view: view(null),
        endpoint: "https://box.test/graphql",
      })
    ).container;
    expect(container.querySelector(".sdl-card-trend")).toBeNull();
  });
});
