// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/discover/context";
import { pageState } from "@/discover/state";
import { Pager, PagerIndex } from "@/discover/ui/pager";

const repaint = vi.fn();

/**
 * The pager is Stash's own `Pagination`, which builds React-Bootstrap
 * buttons. jsdom has no Bootstrap namespace, so this stubs the two components
 * a two-page list needs; the real markup is covered by the E2E suite.
 */
function StubButton(props: Record<string, unknown>): unknown {
  return React.createElement(
    "button",
    {
      type: "button",
      onClick: props.onClick,
      disabled: props.disabled,
      className: props.className,
    },
    props.children
  );
}

function StubButtonGroup(props: Record<string, unknown>): unknown {
  return React.createElement(
    "div",
    { className: props.className },
    props.children
  );
}

beforeEach(() => {
  pageState.page = 1;
  vi.clearAllMocks();
  setLocale("");
  (window as unknown as { PluginApi?: Record<string, unknown> }).PluginApi = {
    React,
    libraries: {
      Bootstrap: { Button: StubButton, ButtonGroup: StubButtonGroup },
    },
  };
  setPageActions({
    render: repaint,
    refresh: vi.fn(),
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerfModal: vi.fn(),
    ignoredPerformers: () => ({}),
    pollFollows: vi.fn(),
    layoutCards: vi.fn(),
    applyBadgePrefs: vi.fn(),
    isPerformerIgnored: () => false,
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  setLocale("");
});

describe("Pager", () => {
  it("renders nothing with a single page", () => {
    const container = render(
      React.createElement(Pager, { total: 5, perPage: 20 })
    ).container;
    expect(container.querySelector(".pagination-footer-container")).toBeNull();
  });

  it("floats in the native sticky footer", () => {
    const container = render(
      React.createElement(Pager, { total: 40, perPage: 20 })
    ).container;
    const footer = container.querySelector(".pagination-footer-container");
    expect(footer).not.toBeNull();
    expect(footer?.querySelector(".pagination-footer")).not.toBeNull();
  });

  it("moves the page and asks for a repaint", () => {
    const container = render(
      React.createElement(Pager, { total: 40, perPage: 20 })
    ).container;
    const buttons = [...container.querySelectorAll("button")];
    // « < 1 2 > »
    expect(buttons).toHaveLength(6);
    expect((buttons[0] as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(buttons[buttons.length - 2] as Element);
    expect(pageState.page).toBe(2);
    expect(repaint).toHaveBeenCalledTimes(1);

    // The component repaints through the caller; a fresh mount models page 2.
    pageState.page = 2;
    cleanup();
    const second = render(
      React.createElement(Pager, { total: 40, perPage: 20 })
    ).container;
    fireEvent.click(second.querySelectorAll("button")[0] as Element);
    expect(pageState.page).toBe(1);
  });

  it("uses the native page-count control from four pages", () => {
    const container = render(
      React.createElement(Pager, { total: 100, perPage: 20 })
    ).container;
    // The count button replaces the numbered buttons; the dropdown needs more
    // Bootstrap than this stub provides, so only its absence is asserted here.
    expect(container.querySelectorAll("button").length).toBeGreaterThan(2);
    expect(container.querySelector(".page-count-container")).not.toBeNull();
  });
});

describe("PagerIndex", () => {
  it("shows the native result index", () => {
    const container = render(
      React.createElement(PagerIndex, { total: 40, perPage: 20 })
    ).container;
    expect(container.querySelector(".paginationIndex")?.textContent).toContain(
      "1-20 of 40"
    );
  });

  it("carries the byline node", () => {
    const container = render(
      React.createElement(PagerIndex, {
        total: 40,
        perPage: 20,
        byline: React.createElement("em", null, "notes"),
      })
    ).container;
    expect(container.querySelector("em")?.textContent).toBe("notes");
  });
});
