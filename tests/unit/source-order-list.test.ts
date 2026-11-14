// @vitest-environment jsdom
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { moveSource } from "@/config/source-order";
import { SourceOrderList } from "@/features/settings/sources/source-order-list";
import { t } from "@/lib/i18n";
import { installOverlayStubs } from "./helpers/overlay-stubs";

// The drag is SortableJS's; these tests are about the rows and the switches.
vi.mock("sortablejs", () => ({
  default: { create: () => ({ destroy() {} }) },
}));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

const BOXES = [
  { endpoint: "https://javstash.org/graphql", name: "JAVStash" },
  { endpoint: "https://stashdb.org/graphql", name: "StashDB" },
];

describe("moveSource", () => {
  it("moves an entry, keeping the rest in order", () => {
    const list = [
      { endpoint: "a", enabled: true },
      { endpoint: "b", enabled: true },
      { endpoint: "c", enabled: true },
    ];
    expect(moveSource(list, 0, 2).map((entry) => entry.endpoint)).toEqual([
      "b",
      "c",
      "a",
    ]);
    expect(moveSource(list, 2, 0).map((entry) => entry.endpoint)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });
});

describe("SourceOrderList", () => {
  let changed: (next: unknown) => void;

  beforeEach(() => {
    installOverlayStubs();
    changed = vi.fn();
  });

  it("draws one row per configured box, in the stored order", () => {
    const { container } = render(
      React.createElement(SourceOrderList, {
        boxes: BOXES,
        value: JSON.stringify([
          { endpoint: "https://stashdb.org/graphql", enabled: false },
          { endpoint: "https://javstash.org/graphql", enabled: true },
        ]),
        onChange: changed,
      })
    );
    const rows = container.querySelectorAll(".sdl-source-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.querySelector(".sdl-source-name")?.textContent).toBe(
      "StashDB"
    );
    expect(rows[0]?.className).toContain("is-off");
    expect(rows[0]?.querySelector("input")).not.toBeNull();
    expect(rows[1]?.querySelector(".sdl-source-name")?.textContent).toBe(
      "JAVStash"
    );
  });

  it("shows the subscribed counts of every kind", () => {
    const { container } = render(
      React.createElement(SourceOrderList, {
        boxes: BOXES,
        value: undefined,
        onChange: changed,
        counts: {
          "https://stashdb.org/graphql": {
            endpoint: "https://stashdb.org/graphql",
            performers: 12,
            studios: 3,
            tags: 8,
          },
        },
      })
    );
    const row = Array.from(container.querySelectorAll(".sdl-source-row")).find(
      (candidate) =>
        candidate.getAttribute("data-endpoint") ===
        "https://stashdb.org/graphql"
    );
    const cells = Array.from(row?.querySelectorAll(".sdl-source-count") ?? []);
    expect(cells.map((cell) => cell.textContent)).toEqual(["12", "3", "8"]);
    expect(cells[0]?.getAttribute("title")).toBe(
      t("dp.settings.countPerformers")
    );

    // A source with nothing subscribed still shows the three counts as
    // zeroes: a row that vanished would read as "not counted".
    const other = Array.from(
      container.querySelectorAll(".sdl-source-row")
    ).find(
      (candidate) =>
        candidate.getAttribute("data-endpoint") ===
        "https://javstash.org/graphql"
    );
    const zeroes = Array.from(
      other?.querySelectorAll(".sdl-source-count") ?? []
    );
    expect(zeroes.map((cell) => cell.textContent)).toEqual(["0", "0", "0"]);
    // Zero is not a link: there is no list to open.
    expect(zeroes.every((cell) => cell.tagName !== "A")).toBe(true);
  });

  it("marks the source the order puts first", () => {
    const { container } = render(
      React.createElement(SourceOrderList, {
        boxes: BOXES,
        value: undefined,
        onChange: changed,
      })
    );
    const badges = [...container.querySelectorAll(".sdl-source-badge")];
    expect(badges.map((badge) => badge.textContent)).toEqual(["Default"]);
    expect(
      container
        .querySelectorAll(".sdl-source-row")[0]
        ?.querySelector(".sdl-source-badge")
    ).not.toBeNull();
  });

  it("marks the source this tab picked", () => {
    sessionStorage.setItem("SDL:sourcePick", "https://stashdb.org/graphql");
    const { container } = render(
      React.createElement(SourceOrderList, {
        boxes: BOXES,
        value: undefined,
        onChange: changed,
      })
    );
    const badges = [...container.querySelectorAll(".sdl-source-badge")];
    expect(badges.map((badge) => badge.textContent)).toEqual([
      "Default",
      "This tab",
    ]);
    expect(
      container
        .querySelectorAll(".sdl-source-row")[1]
        ?.querySelector(".sdl-source-badge")?.textContent
    ).toBe("This tab");
  });

  it("drops the pick once its source becomes the first one", () => {
    sessionStorage.setItem("SDL:sourcePick", "https://javstash.org/graphql");
    const { container } = render(
      React.createElement(SourceOrderList, {
        boxes: BOXES,
        value: undefined,
        onChange: changed,
      })
    );
    // The picked source is already the first one; any change to the list
    // re-checks that and drops the pick.
    const inputs = container.querySelectorAll(".sdl-source-row input");
    (inputs[1] as HTMLInputElement).click();
    expect(sessionStorage.getItem("SDL:sourcePick")).toBeNull();
  });

  it("turns a source off and emits the whole list", () => {
    const { container } = render(
      React.createElement(SourceOrderList, {
        boxes: BOXES,
        value: undefined,
        onChange: changed,
      })
    );
    const input = container.querySelector(
      ".sdl-source-row input"
    ) as HTMLInputElement;
    input.click();
    expect(changed).toHaveBeenCalledWith([
      { endpoint: "https://javstash.org/graphql", enabled: false },
      { endpoint: "https://stashdb.org/graphql", enabled: true },
    ]);
  });
});
