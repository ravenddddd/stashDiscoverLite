// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { layoutCardGrid } from "@/ui/scene-list/grid";

/**
 * The native grid sizing pass. jsdom has no layout, so the container width is
 * defined on the element; the three branches are what the tab and the Discover
 * page actually hit.
 */
function makeGrid(options: {
  display?: string;
  width?: number;
  cards?: number;
}): { grid: HTMLElement; cards: HTMLElement[] } {
  const grid = document.createElement("div");
  grid.className = "sdl-card-grid";
  grid.setAttribute("data-zoom", "1");
  if (options.display) grid.style.display = options.display;
  for (let i = 0; i < (options.cards ?? 2); i++) {
    const card = document.createElement("div");
    card.className = "scene-card";
    grid.appendChild(card);
  }
  Object.defineProperty(grid, "clientWidth", {
    value: options.width ?? 0,
    configurable: true,
  });
  document.body.appendChild(grid);
  return {
    grid,
    cards: [...grid.querySelectorAll<HTMLElement>(".scene-card")],
  };
}

describe("layoutCardGrid", () => {
  it("sizes the cards from the container and the zoom", () => {
    const { cards } = makeGrid({ width: 1410 });
    layoutCardGrid();
    // maxUsable 1380, zoom 1 (340) -> 5 columns -> 1380 / 5 - 10.
    expect(cards.map((card) => card.style.width)).toEqual(["266px", "266px"]);
  });

  it("leaves a hidden grid's cards unsized", () => {
    const { cards } = makeGrid({ width: 0 });
    cards[0]?.style.setProperty("width", "110px");
    layoutCardGrid();
    // The tab's data can land while the pane is display:none, where there is
    // no width to measure; a size written then would stick at the minimum.
    expect(cards.map((card) => card.style.width)).toEqual(["", ""]);
  });

  it("does not touch a CSS grid's columns", () => {
    const { cards } = makeGrid({ display: "grid", width: 800 });
    cards[0]?.style.setProperty("width", "110px");
    layoutCardGrid();
    expect(cards.map((card) => card.style.width)).toEqual(["", ""]);
  });

  it("counts columns as if the page's scrollbar were not there", () => {
    // The same grid width must give the same column count whether or not the
    // page happens to scroll: 1456 is just under the four-column bucket at
    // 480, and the 15px a scrollbar costs used to keep it at three.
    const originalInner = window.innerWidth;
    Object.defineProperty(window, "innerWidth", {
      value: 1471,
      configurable: true,
    });
    Object.defineProperty(document.documentElement, "clientWidth", {
      value: 1456,
      configurable: true,
    });
    const { grid, cards } = makeGrid({ width: 1456 });
    grid.setAttribute("data-zoom", "2");
    layoutCardGrid();
    // 1456 + 15 - 30 = 1441 → four columns; cards size to the real width.
    expect(cards[0]?.style.width).toBe("346.5px");
    Object.defineProperty(document.documentElement, "clientWidth", {
      value: 0,
      configurable: true,
    });
    Object.defineProperty(window, "innerWidth", {
      value: originalInner,
      configurable: true,
    });
  });

  it("uses the single-column width on a phone", () => {
    const original = window.innerWidth;
    Object.defineProperty(window, "innerWidth", {
      value: 390,
      configurable: true,
    });
    const { cards } = makeGrid({ width: 380 });
    layoutCardGrid();
    Object.defineProperty(window, "innerWidth", {
      value: original,
      configurable: true,
    });
    expect(cards[0]?.style.width).toBe("370px");
  });
});
