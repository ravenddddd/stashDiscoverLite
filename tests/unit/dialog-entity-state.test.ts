// @vitest-environment jsdom
/**
 * The scene dialog's entity states.
 *
 * The state lives on the local record, so the dialog maps each box entity's
 * `localId` to the session's state map; a row without a local id has none and
 * keeps the source cloud. The marks use the same glyphs as everywhere else.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { StudioCard } from "@/native/components/Studios/StudioCard";
import { entityStateIn } from "@/features/dialog/details/state";

beforeEach(() => {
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

describe("entityStateIn", () => {
  const states = new Map<string, "subscribed" | "ignored">([
    ["performer:7", "subscribed"],
    ["tag:3", "ignored"],
  ]);

  it("reads the state by kind and local id", () => {
    expect(entityStateIn(states, "performer", "7")).toBe("subscribed");
    expect(entityStateIn(states, "tag", "3")).toBe("ignored");
    expect(entityStateIn(states, "studio", "7")).toBeNull();
  });

  it("a source-only row has no state", () => {
    expect(entityStateIn(states, "performer", undefined)).toBeNull();
    expect(entityStateIn(states, "performer", null)).toBeNull();
    expect(entityStateIn(states, "performer", "")).toBeNull();
  });
});

describe("StudioCard's state mark", () => {
  it("draws the state in the cloud's slot", () => {
    const container = render(
      React.createElement(StudioCard, {
        studio: { name: "DAHLIA" },
        titleState: "subscribed",
      })
    ).container;
    expect(
      container.querySelector(".sdl-title-cloud svg")?.getAttribute("data-icon")
    ).toBe("rss");
  });

  it("keeps the cloud for a source-only studio and adds the state beside it", () => {
    const container = render(
      React.createElement(StudioCard, {
        studio: { name: "DAHLIA" },
        sourceOnly: true,
        titleState: "ignored",
      })
    ).container;
    const icons = Array.from(
      container.querySelectorAll(".sdl-title-cloud svg")
    ).map((svg) => svg.getAttribute("data-icon"));
    expect(icons).toEqual(["cloud", "eye-slash"]);
  });
});
