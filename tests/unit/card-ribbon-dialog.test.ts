// @vitest-environment jsdom
/**
 * The card-ribbon dialog: the rows, their order and the switches. Every
 * change saves at once, so the assertions read the last value handed to
 * `onSave`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { CardRibbonSetting } from "@/features/settings/cards/ribbon-dialog";
import { DEFAULT_CARD_RIBBON, type RibbonEntry } from "@/config/card-ribbon";

vi.mock("sortablejs", () => ({
  default: { create: () => ({ destroy() {} }) },
}));

let saved: RibbonEntry[][] = [];

function open(raw?: unknown): HTMLElement {
  const { container } = render(
    React.createElement(CardRibbonSetting, {
      raw,
      onSave: (entries: RibbonEntry[]) => saved.push(entries),
    })
  );
  const button = container.querySelector(
    ".sdl-card-ribbon-open"
  ) as HTMLElement | null;
  expect(button).not.toBeNull();
  fireEvent.click(button as HTMLElement);
  return container;
}

function rowsOf(container: HTMLElement): Element[] {
  return [...container.querySelectorAll(".sdl-ribbon-row")];
}

function lastSave(): RibbonEntry[] {
  const last = saved[saved.length - 1];
  if (!last) throw new Error("nothing was saved");
  return last;
}

beforeEach(() => {
  setLocale("");
  saved = [];
  installReactDom();
});

afterEach(() => {
  cleanup();
});

describe("CardRibbonSetting", () => {
  it("lists the default order, one row per kind", () => {
    const container = open();
    expect(
      rowsOf(container).map((row) => row.getAttribute("data-kind"))
    ).toEqual(DEFAULT_CARD_RIBBON.map((entry) => entry.kind));
  });

  it("switches a kind off and saves the whole list", () => {
    const container = open();
    const toggle = container.querySelector(
      "#sdl-ribbon-preview"
    ) as HTMLInputElement | null;
    expect(toggle).not.toBeNull();
    fireEvent.click(toggle as HTMLInputElement);

    const savedList = lastSave();
    expect(savedList.find((entry) => entry.kind === "preview")?.enabled).toBe(
      false
    );
    // Every kind is written, not only the one that changed.
    expect(savedList.map((entry) => entry.kind)).toEqual(
      DEFAULT_CARD_RIBBON.map((entry) => entry.kind)
    );
  });

  it("reads an order the reader saved before", () => {
    const container = open([
      { kind: "ignored", enabled: true },
      { kind: "preview", enabled: false },
    ]);
    expect(
      rowsOf(container).map((row) => row.getAttribute("data-kind"))
    ).toEqual(["ignored", "preview", "wanted", "owned", "rank"]);
  });
});
