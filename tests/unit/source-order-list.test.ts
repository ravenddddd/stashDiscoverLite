// @vitest-environment jsdom
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { moveSource } from "@/config/source-order";
import { SourceOrderList } from "@/discover/views/source-order-list";

// The drag is SortableJS's; these tests are about the rows and the switches.
vi.mock("sortablejs", () => ({
  default: { create: () => ({ destroy() {} }) },
}));

afterEach(cleanup);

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
    const rows = container.querySelectorAll(".sdr-source-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.querySelector(".sdr-source-name")?.textContent).toBe(
      "StashDB"
    );
    expect(rows[0]?.className).toContain("is-off");
    expect(rows[0]?.querySelector("input")).not.toBeNull();
    expect(rows[1]?.querySelector(".sdr-source-name")?.textContent).toBe(
      "JAVStash"
    );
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
      ".sdr-source-row input"
    ) as HTMLInputElement;
    input.click();
    expect(changed).toHaveBeenCalledWith([
      { endpoint: "https://javstash.org/graphql", enabled: false },
      { endpoint: "https://stashdb.org/graphql", enabled: true },
    ]);
  });
});
