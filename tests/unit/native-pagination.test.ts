// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { Pagination, PaginationIndex } from "@/native/Pagination";

/**
 * The wrapper is Stash's own `Pagination`, which builds React-Bootstrap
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
  vi.clearAllMocks();
  setLocale("");
  (window as unknown as { PluginApi?: Record<string, unknown> }).PluginApi = {
    React,
    libraries: {
      Bootstrap: { Button: StubButton, ButtonGroup: StubButtonGroup },
    },
  };
});

afterEach(() => {
  cleanup();
  setLocale("");
});

describe("Pagination", () => {
  it("renders nothing with a single page", () => {
    const container = render(
      React.createElement(Pagination, {
        itemsPerPage: 20,
        currentPage: 1,
        totalItems: 5,
        onChangePage: vi.fn(),
      })
    ).container;
    expect(container.querySelector(".pagination")).toBeNull();
  });

  it("names the page it moves to", () => {
    const onChangePage = vi.fn();
    const container = render(
      React.createElement(Pagination, {
        itemsPerPage: 20,
        currentPage: 1,
        totalItems: 40,
        onChangePage,
      })
    ).container;
    const buttons = [...container.querySelectorAll("button")];
    // « < 1 2 > »
    expect(buttons).toHaveLength(6);
    expect((buttons[0] as HTMLButtonElement).disabled).toBe(true);

    // The row is `« < 1 2 > »`; the second-to-last button is "next".
    fireEvent.click(buttons[buttons.length - 2] as Element);
    expect(onChangePage).toHaveBeenCalledWith(2);
  });

  it("stops the jump controls at the stored pages", () => {
    const onChangePage = vi.fn();
    const container = render(
      React.createElement(Pagination, {
        itemsPerPage: 10,
        currentPage: 1,
        totalItems: 30,
        onChangePage,
        // Two pages are stored; the third is reachable only by "next".
        jumpLimit: 2,
      })
    ).container;
    const buttons = [...container.querySelectorAll("button")];
    const page = (n: number) =>
      buttons.find((button) => button.textContent === String(n)) as
        | HTMLButtonElement
        | undefined;
    expect(page(2)?.disabled).toBe(false);
    expect(page(3)?.disabled).toBe(true);

    // The last-page jump stops at the stored edge instead of the real end.
    const last = buttons[buttons.length - 1] as HTMLButtonElement;
    fireEvent.click(last);
    expect(onChangePage).toHaveBeenCalledWith(2);
  });

  it("uses the native page-count control from four pages", () => {
    const container = render(
      React.createElement(Pagination, {
        itemsPerPage: 20,
        currentPage: 1,
        totalItems: 100,
        onChangePage: vi.fn(),
      })
    ).container;
    // The count button replaces the numbered buttons; the dropdown needs more
    // Bootstrap than this stub provides, so only its absence is asserted here.
    expect(container.querySelectorAll("button").length).toBeGreaterThan(2);
    expect(container.querySelector(".page-count-container")).not.toBeNull();
  });
});

describe("PaginationIndex", () => {
  it("shows the native result index", () => {
    const container = render(
      React.createElement(PaginationIndex, {
        itemsPerPage: 20,
        currentPage: 1,
        totalItems: 40,
      })
    ).container;
    expect(container.querySelector(".paginationIndex")?.textContent).toContain(
      "1-20 of 40"
    );
  });

  it("carries the byline node", () => {
    const container = render(
      React.createElement(PaginationIndex, {
        itemsPerPage: 20,
        currentPage: 1,
        totalItems: 40,
        metadataByline: React.createElement("em", null, "notes"),
      })
    ).container;
    expect(container.querySelector("em")?.textContent).toBe("notes");
  });
});
