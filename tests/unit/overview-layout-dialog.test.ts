// @vitest-environment jsdom
/**
 * The overview layout dialog: the list, the rows field, the add picker and the
 * delete button. Every change saves at once, so the assertions read the last
 * value handed to `onSave`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { OverviewLayoutSetting } from "@/features/settings/overview/layout-dialog";
import { DEFAULT_OVERVIEW, type OverviewEntry } from "@/config/overview-layout";

vi.mock("sortablejs", () => ({
  default: { create: () => ({ destroy() {} }) },
}));

let saved: OverviewEntry[][] = [];

function open(raw?: unknown): HTMLElement {
  const { container } = render(
    React.createElement(OverviewLayoutSetting, {
      raw,
      onSave: (entries: OverviewEntry[]) => saved.push(entries),
    })
  );
  const button = container.querySelector(
    ".sdl-overview-open"
  ) as HTMLElement | null;
  expect(button).not.toBeNull();
  fireEvent.click(button as HTMLElement);
  return container;
}

function rowsOf(container: HTMLElement): Element[] {
  return [...container.querySelectorAll(".sdl-overview-row")];
}

/** The last layout handed to `onSave`; a test that reads it saved something. */
function lastSave(): OverviewEntry[] {
  const last = saved[saved.length - 1];
  if (!last) throw new Error("nothing was saved");
  return last;
}

/** The first row of the dialog's list. */
function firstRow(container: HTMLElement): Element {
  const row = rowsOf(container)[0];
  if (!row) throw new Error("the list is empty");
  return row;
}

/** The add menu's entries, in layout order. */
function itemsOf(container: HTMLElement): Element[] {
  return [...container.querySelectorAll(".sdl-overview-add .dropdown-item")];
}

beforeEach(() => {
  setLocale("");
  saved = [];
  installReactDom();
});

afterEach(() => {
  cleanup();
});

describe("OverviewLayoutSetting", () => {
  it("lists the default layout, one row per module", () => {
    const container = open();
    const rows = rowsOf(container);
    expect(rows.map((row) => row.getAttribute("data-type"))).toEqual(
      DEFAULT_OVERVIEW.map((entry) => entry.type)
    );
    // Every type is in the layout, so the add menu has nothing to offer.
    const toggle = container.querySelector(
      ".sdl-overview-add .dropdown-toggle"
    ) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(itemsOf(container)).toHaveLength(0);
  });

  it("deletes a module and saves the rest", () => {
    const container = open();
    fireEvent.click(
      firstRow(container).querySelector(".sdl-overview-remove") as Element
    );
    const last = lastSave();
    expect(last.map((entry) => entry.type)).not.toContain("scene.subscribed");
    expect(last).toHaveLength(DEFAULT_OVERVIEW.length - 1);

    // The type is free again, so the menu offers it back.
    expect(itemsOf(container).map((item) => item.textContent)).toContain(
      "Subscribed"
    );
  });

  it("adds a module the layout does not have yet", () => {
    const container = open("[]");
    expect(rowsOf(container)).toHaveLength(0);
    fireEvent.click(
      itemsOf(container).find(
        (item) => item.textContent === "Co-stars"
      ) as Element
    );
    expect(lastSave()).toEqual([{ type: "performer.costars", rows: 1 }]);
  });

  it("clamps the rows field on blur", () => {
    const container = open();
    const input = firstRow(container).querySelector(
      ".sdl-overview-rows"
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "9" } });
    fireEvent.blur(input);
    expect(lastSave()[0]).toEqual({ type: "scene.subscribed", rows: 3 });
  });
});
