// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { type PagerContext, pagerBar, pagerNav } from "@/discover/ui/pager";

let page = 1;
const render = vi.fn();
const refresh = vi.fn();

const ctx: PagerContext = {
  page: () => page,
  setPage: (next) => {
    page = next;
  },
  render,
  refresh,
};

beforeEach(() => {
  page = 1;
  vi.clearAllMocks();
  setLocale("");
});

afterEach(() => setLocale(""));

describe("pagerNav", () => {
  it("is absent with a single page", () => {
    expect(pagerNav(1, ctx)).toBeNull();
  });

  it("highlights the current page and disables the ends", () => {
    page = 1;
    const nav = pagerNav(5, ctx)!;
    const buttons = [...nav.querySelectorAll("button")];
    expect(buttons[0]?.disabled).toBe(true);
    expect(buttons[buttons.length - 1]?.disabled).toBe(false);
    expect(nav.querySelectorAll(".sdr-dp-pg.on")[0]?.textContent).toBe("1");
  });

  it("moves the page and repaints", () => {
    page = 2;
    const nav = pagerNav(5, ctx)!;
    const buttons = [...nav.querySelectorAll("button")];
    (buttons[buttons.length - 1] as HTMLButtonElement).click();
    expect(page).toBe(3);
    expect(render).toHaveBeenCalledTimes(1);

    (buttons[0] as HTMLButtonElement).click();
    expect(page).toBe(2);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("keeps a five-page window around the current page", () => {
    page = 10;
    const nav = pagerNav(20, ctx)!;
    const labels = [...nav.querySelectorAll(".sdr-dp-pg")]
      .map((node) => node.textContent)
      .filter((text) => /^\d+$/.test(text ?? ""));
    expect(labels).toEqual(["8", "9", "10", "11", "12"]);
  });
});

describe("pagerBar", () => {
  it("is absent in the compact variant with one page and no trim", () => {
    expect(pagerBar("overview", 3, 1, 20, { top: true }, ctx)).toBeNull();
  });

  it("shows the count and the cache chip when the cache was trimmed", () => {
    const bar = pagerBar(
      "overview",
      12,
      1,
      20,
      { top: true, trim: { kept: 12, seen: 30 } },
      ctx
    )!;
    expect(bar.querySelector(".sdr-dp-pcount")?.textContent).toBe("12 scenes");
    const chip = bar.querySelector(".sdr-dp-cachetrim") as HTMLButtonElement;
    expect(chip.textContent).toBe("Cache incomplete");
    expect(chip.title).toContain("12 of 30");
    chip.click();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("shows the page count in the standalone variant", () => {
    page = 2;
    const bar = pagerBar("perfFilter", 45, 3, 20, {}, ctx)!;
    expect(bar.querySelector(".sdr-dp-pcount")?.textContent).toBe(
      "Page 2 / 3 · 45 items"
    );
    expect(bar.querySelectorAll(".sdr-dp-pg").length).toBeGreaterThan(1);
  });

  it("keeps only the buttons in the plain variant", () => {
    const bar = pagerBar("follow", 45, 3, 20, { plain: true }, ctx)!;
    expect(bar.className).toContain("is-end");
    expect(bar.querySelector(".sdr-dp-pcount")).toBeNull();
    expect(pagerBar("follow", 45, 1, 20, { plain: true }, ctx)).toBeNull();
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    page = 2;
    const bar = pagerBar("perfFilter", 45, 3, 20, {}, ctx)!;
    expect(bar.querySelector(".sdr-dp-pcount")?.textContent).toBe(
      "第 2 / 3 页 · 共 45 项"
    );
  });
});
