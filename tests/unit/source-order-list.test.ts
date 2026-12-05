// @vitest-environment jsdom
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { moveSource } from "@/config/source-order";
import { sessionSource, setSessionSource } from "@/stores/session-source";
import { SourceOrderList } from "@/features/settings/sources/source-order-list";
import { t, tn } from "@/lib/i18n";
import { installOverlayStubs } from "./helpers/overlay-stubs";

// The drag is SortableJS's; these tests are about the rows and the switches,
// plus the one commit both paths share.
const drag = vi.hoisted(() => ({
  onEnd: null as
    | null
    | ((event: { oldIndex?: number; newIndex?: number }) => void),
}));
vi.mock("sortablejs", () => ({
  default: {
    create: (_host: Element, options: { onEnd?: typeof drag.onEnd }) => {
      drag.onEnd = options.onEnd ?? null;
      return { destroy() {} };
    },
  },
}));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

const BOXES = [
  {
    endpoint: "https://javstash.org/graphql",
    name: "JAVStash",
    status: "ok",
  },
  { endpoint: "https://stashdb.org/graphql", name: "StashDB", status: "ok" },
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

  it("drops the session pick when a drag puts it first", () => {
    setSessionSource("https://stashdb.org/graphql");
    render(
      React.createElement(SourceOrderList, {
        boxes: BOXES,
        value: "",
        onChange: changed,
      })
    );
    // StashDB is second; dragging it to the top makes the pick meaningless.
    drag.onEnd?.({ oldIndex: 1, newIndex: 0 });

    expect(changed).toHaveBeenCalled();
    expect(sessionSource()).toBe("");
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

  it("shows a box this plugin cannot read off, with a red dot and its switch disabled", () => {
    const { container } = render(
      React.createElement(SourceOrderList, {
        boxes: [
          ...BOXES,
          {
            endpoint: "https://theporndb.net/graphql",
            name: "TPDB",
            status: "unsupported",
            detail: 'graphql: Cannot query field "version"',
          },
        ],
        value: undefined,
        onChange: changed,
      })
    );
    const row = [...container.querySelectorAll(".sdl-source-row")].find(
      (candidate) =>
        candidate.getAttribute("data-endpoint") ===
        "https://theporndb.net/graphql"
    );
    expect(row?.className).toContain("is-off");
    const dot = row?.querySelector(".sdl-source-dot");
    expect(dot?.className).toContain("sdl-source-dot-unsupported");
    expect(dot?.getAttribute("title")).toContain(
      t("sdl.settings.plugin.source.state.unsupported")
    );
    expect(dot?.getAttribute("title")).toContain("Cannot query field");
    expect(
      (row?.querySelector("input") as HTMLInputElement | null)?.disabled
    ).toBe(true);
  });

  it("keeps an errored box on, marks it unavailable, and re-checks it from the dot", () => {
    const refresh = vi.fn();
    const { container } = render(
      React.createElement(SourceOrderList, {
        boxes: [
          {
            endpoint: "https://stashdb.org/graphql",
            name: "StashDB",
            status: "error",
            detail: "network: down",
          },
        ],
        value: undefined,
        onChange: changed,
        onRefreshSource: refresh,
      })
    );
    const row = container.querySelector(".sdl-source-row");
    expect(row?.className).toContain("is-blocked");
    const dot = row?.querySelector(".sdl-source-dot");
    expect(dot?.tagName).toBe("BUTTON");
    expect(dot?.className).toContain("sdl-source-dot-error");
    expect(dot?.getAttribute("title")).toContain("network: down");
    expect(
      (row?.querySelector("input") as HTMLInputElement | null)?.disabled
    ).toBe(false);
    expect(row?.textContent).toContain(
      t("sdl.settings.plugin.source.state.unavailable")
    );

    (dot as HTMLButtonElement).click();
    expect(refresh).toHaveBeenCalledWith("https://stashdb.org/graphql");
  });

  it("marks a connected box with a green dot that names its version", () => {
    const { container } = render(
      React.createElement(SourceOrderList, {
        boxes: [
          {
            endpoint: "https://stashdb.org/graphql",
            name: "StashDB",
            status: "ok",
            version: "v0.10.3",
            build_type: "OFFICIAL",
          },
        ],
        value: undefined,
        onChange: changed,
      })
    );
    const row = container.querySelector(".sdl-source-row");
    const dot = row?.querySelector(".sdl-source-dot");
    expect(dot?.className).toContain("sdl-source-dot-ok");
    expect(dot?.getAttribute("title")).toContain("v0.10.3");
    expect(dot?.getAttribute("title")).toContain("OFFICIAL");
    expect(dot?.getAttribute("title")).not.toContain(
      t("sdl.settings.plugin.source.refresh")
    );
    expect(
      (row?.querySelector("input") as HTMLInputElement | null)?.disabled
    ).toBe(false);
  });

  it("shows each kind's subscribed / ignored pair", () => {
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
        ignored: {
          "https://stashdb.org/graphql": {
            endpoint: "https://stashdb.org/graphql",
            performers: 1,
            studios: 0,
            tags: 4,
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
    expect(cells.map((cell) => cell.textContent)).toEqual([
      "12/1",
      "3/0",
      "8/4",
    ]);

    // The two halves are links to the two lists; a zero half opens the same
    // list, which answers "none here" just as well as a number would.
    const first = cells[0];
    expect(
      first?.querySelector(".sdl-source-count-sub")?.getAttribute("href")
    ).toContain("plugin.stashDiscoverLite.state");
    expect(
      first?.querySelector(".sdl-source-count-ignored")?.getAttribute("href")
    ).toContain("ignored");
    expect(first?.querySelectorAll("a")).toHaveLength(2);
    const studio = cells[1];
    expect(studio?.querySelectorAll("a")).toHaveLength(2);
    expect(
      studio
        ?.querySelector(".sdl-source-count-ignored")
        ?.getAttribute("aria-label")
    ).toBe(t("sdl.settings.plugin.count.ignored", { kind: tn("studios") }));

    // The tooltip says what the pair means without a `title` attribute.
    expect(first?.hasAttribute("title")).toBe(false);
    expect(
      [...(row?.querySelectorAll(".stub-tooltip") ?? [])].map(
        (tip) => tip.textContent
      )[0]
    ).toBe(
      `${t("sdl.settings.plugin.count.subscribed", { kind: tn("performers") })} 12 · ${t(
        "sdl.settings.plugin.count.ignored",
        { kind: tn("performers") }
      )} 1`
    );

    // A source with nothing subscribed still shows the three pairs as zeroes:
    // a row that vanished would read as "not counted".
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
    expect(zeroes.map((cell) => cell.textContent)).toEqual([
      "0/0",
      "0/0",
      "0/0",
    ]);
    // Every half is a link, zero or not: the empty list is the answer.
    expect(
      zeroes.every((cell) => cell.querySelectorAll("a").length === 2)
    ).toBe(true);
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
