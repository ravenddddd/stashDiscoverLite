// @vitest-environment jsdom
/**
 * The co-star card's count popover draws the same row the scene card's
 * performer popover does — portrait, link, name chip — so the two cards
 * cannot show the same performer in two shapes. The row component is shared;
 * these tests pin the data the performer cards hand it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { PartnersPopoverButton } from "@/features/discover/ui/partners-popover";
import { installOverlayStubs } from "./helpers/overlay-stubs";

beforeEach(() => {
  installReactDom();
  installOverlayStubs();
  localStorage.clear();
  setLocale("");
  document.body.innerHTML = "";
  // The hover popover's content lives in Stash's Overlay; the stub renders it
  // inline so the rows are readable without a hover.
  const target = window as unknown as {
    PluginApi: { libraries: Record<string, unknown> };
  };
  target.PluginApi.libraries = {
    ...(target.PluginApi.libraries as Record<string, unknown>),
    FontAwesomeSolid: {
      ...((target.PluginApi.libraries as Record<string, unknown>)
        .FontAwesomeSolid as Record<string, unknown> | undefined),
      faRss: { iconName: "rss" },
    },
    ReactFontAwesome: {
      FontAwesomeIcon: (props: { icon?: { iconName?: string } }) =>
        React.createElement("svg", {
          "data-icon": String(props.icon?.iconName ?? ""),
        }),
    },
  };
  const bootstrap = target.PluginApi.libraries.Bootstrap as Record<
    string,
    unknown
  >;
  const inline = (props: { children?: unknown }) => props.children ?? null;
  target.PluginApi.libraries.Bootstrap = {
    ...bootstrap,
    Overlay: inline,
    Popover: inline,
  };
});

afterEach(() => {
  cleanup();
});

function row(props: {
  partners: Array<{ name?: string; image?: string; href?: string }>;
}): HTMLElement {
  return render(React.createElement(PartnersPopoverButton, props)).container;
}

describe("the co-star card's partners popover", () => {
  it("draws the followed performer's portrait and page, like the scene card", () => {
    const container = row({
      partners: [
        {
          name: "Alice",
          image: "/performers/1/image",
          href: "/plugins/stashDiscoverLite/performer/p1/recent",
        },
      ],
    });
    const portrait = container.querySelector(
      ".performer-tag-container img"
    ) as HTMLImageElement;
    expect(portrait.getAttribute("src")).toBe("/performers/1/image");
    const link = container.querySelector(
      ".sdl-tag-source-link"
    ) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/performer/p1/recent"
    );
    expect(link.getAttribute("title")).toBe("Subscribed");
    // The partner is a followed performer: the row says so, like the cards.
    expect(
      container
        .querySelector(".sdl-tag-source-link svg")
        ?.getAttribute("data-icon")
    ).toBe("rss");
    expect(container.querySelector(".tag-item")?.textContent).toBe("Alice");
  });

  it("keeps a partner the store only names as a plain chip", () => {
    const container = row({ partners: [{ name: "Bob" }] });
    expect(container.querySelector(".performer-tag-container img")).toBeNull();
    expect(container.querySelector(".tag-item")?.textContent).toBe("Bob");
  });
});
