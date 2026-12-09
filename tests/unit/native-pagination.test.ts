// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import {
  Pagination,
  PaginationIndex,
} from "@/native/components/List/Pagination";

beforeEach(() => {
  vi.clearAllMocks();
  setLocale("");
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

  it("ends the range where the rows on the page do", () => {
    // A server-paged window can come up short: 20 rows in a 40-row page.
    const container = render(
      React.createElement(PaginationIndex, {
        itemsPerPage: 40,
        currentPage: 1,
        totalItems: 506,
        rowCount: 20,
      })
    ).container;
    expect(container.querySelector(".paginationIndex")?.textContent).toContain(
      "1-20 of 506"
    );
    // The second page's range starts where its own rows do.
    const second = render(
      React.createElement(PaginationIndex, {
        itemsPerPage: 40,
        currentPage: 2,
        totalItems: 506,
        rowCount: 7,
      })
    ).container;
    expect(second.querySelector(".paginationIndex")?.textContent).toContain(
      "41-47 of 506"
    );
    // No rows on the page keeps the page-sized range: there is no honest
    // "1-0" to draw.
    const empty = render(
      React.createElement(PaginationIndex, {
        itemsPerPage: 40,
        currentPage: 1,
        totalItems: 506,
        rowCount: 0,
      })
    ).container;
    expect(empty.querySelector(".paginationIndex")?.textContent).toContain(
      "1-40 of 506"
    );
  });

  it("marks an approximate total with a tilde", () => {
    const container = render(
      React.createElement(PaginationIndex, {
        itemsPerPage: 20,
        currentPage: 1,
        totalItems: 40,
        totalIsApproximate: true,
        approximateTitle: "Total is approximate",
      })
    ).container;
    const index = container.querySelector(".paginationIndex");
    // The container is a flex row: the separator is a non-breaking space.
    expect(index?.textContent?.replace(/ /g, " ")).toContain("1-20 of ~40");
    const mark = index?.querySelector("[title]");
    expect(mark?.getAttribute("title")).toBe("Total is approximate");
    expect(mark?.getAttribute("aria-label")).toBe("Total is approximate");
  });

  it("marks an approximate total with a plus", () => {
    const container = render(
      React.createElement(PaginationIndex, {
        itemsPerPage: 20,
        currentPage: 1,
        totalItems: 40,
        totalIsApproximate: true,
        approximateMarker: "+",
        approximateTitle: "At least this many",
      })
    ).container;
    const index = container.querySelector(".paginationIndex");
    expect(index?.textContent?.replace(/ /g, " ")).toContain("1-20 of 40+");
    const mark = index?.querySelector("[title]");
    expect(mark?.getAttribute("aria-label")).toBe("At least this many");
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
