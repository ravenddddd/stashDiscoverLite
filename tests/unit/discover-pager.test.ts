// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/discover/context";
import { pageState } from "@/discover/state";
import { Pager } from "@/discover/ui/pager";

const repaint = vi.fn();
const refresh = vi.fn();

function mount(props: Record<string, unknown>): HTMLElement {
  return render(React.createElement(Pager, props)).container;
}

beforeEach(() => {
  pageState.page = 1;
  vi.clearAllMocks();
  setLocale("");
  setPageActions({
    render: repaint,
    refresh,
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
  it("is absent with a single page", () => {
    const container = mount({ total: 3, totalPages: 1, perPage: 20 });
    expect(container.querySelector(".sdr-dp-pager")).toBeNull();
  });

  it("highlights the current page and disables the ends", () => {
    const container = mount({ total: 100, totalPages: 5, perPage: 20 });
    const buttons = [...container.querySelectorAll(".sdr-dp-pg")];
    expect((buttons[0] as HTMLButtonElement).disabled).toBe(true);
    expect((buttons[buttons.length - 1] as HTMLButtonElement).disabled).toBe(
      false
    );
    expect(container.querySelector(".sdr-dp-pg.on")?.textContent).toBe("1");
  });

  it("moves the page and asks for a repaint", () => {
    pageState.page = 2;
    const container = mount({ total: 100, totalPages: 5, perPage: 20 });
    let buttons = [...container.querySelectorAll(".sdr-dp-pg")];
    fireEvent.click(buttons[buttons.length - 1] as Element);
    expect(pageState.page).toBe(3);
    expect(repaint).toHaveBeenCalledTimes(1);

    // The page's repaint is the caller's job; a fresh mount models it.
    pageState.page = 2;
    buttons = [...container.querySelectorAll(".sdr-dp-pg")];
    cleanup();
    const again = mount({ total: 100, totalPages: 5, perPage: 20 });
    fireEvent.click([...again.querySelectorAll(".sdr-dp-pg")][0] as Element);
    expect(pageState.page).toBe(1);
    expect(repaint).toHaveBeenCalledTimes(2);
  });

  it("keeps a five-page window around the current page", () => {
    pageState.page = 10;
    const container = mount({ total: 400, totalPages: 20, perPage: 20 });
    const labels = [...container.querySelectorAll(".sdr-dp-pg")]
      .map((node) => node.textContent)
      .filter((text) => /^\d+$/.test(text ?? ""));
    expect(labels).toEqual(["8", "9", "10", "11", "12"]);
  });

  it("is absent in the compact variant with one page and no trim", () => {
    const container = mount({
      top: true,
      total: 3,
      totalPages: 1,
      perPage: 20,
    });
    expect(container.querySelector(".sdr-dp-pagerow")).toBeNull();
    expect(container.querySelector(".sdr-dp-headrow-pager")).toBeNull();
  });

  it("shows the count and the cache chip when the cache was trimmed", () => {
    const container = mount({
      top: true,
      total: 12,
      totalPages: 1,
      perPage: 20,
      trim: { kept: 12, seen: 30 },
    });
    expect(container.querySelector(".sdr-dp-pcount")?.textContent).toBe(
      "12 scenes"
    );
    const chip = container.querySelector(
      ".sdr-dp-cachetrim"
    ) as HTMLButtonElement;
    expect(chip.textContent).toBe("Cache incomplete");
    expect(chip.title).toContain("12 of 30");
    fireEvent.click(chip);
    expect(refresh).toHaveBeenCalled();
  });

  it("shows the page count in the standalone variant", () => {
    pageState.page = 2;
    const container = mount({ total: 45, totalPages: 3, perPage: 20 });
    expect(container.querySelector(".sdr-dp-pcount")?.textContent).toBe(
      "Page 2 / 3 · 45 items"
    );
    expect(container.querySelectorAll(".sdr-dp-pg").length).toBeGreaterThan(1);
  });

  it("keeps only the buttons in the plain variant", () => {
    const container = mount({
      plain: true,
      total: 45,
      totalPages: 3,
      perPage: 20,
    });
    expect(container.querySelector(".sdr-dp-pagerow")?.className).toContain(
      "is-end"
    );
    expect(container.querySelector(".sdr-dp-pcount")).toBeNull();

    const single = mount({
      plain: true,
      total: 45,
      totalPages: 1,
      perPage: 20,
    });
    expect(single.querySelector(".sdr-dp-pagerow")).toBeNull();
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    pageState.page = 2;
    const container = mount({ total: 45, totalPages: 3, perPage: 20 });
    expect(container.querySelector(".sdr-dp-pcount")?.textContent).toBe(
      "第 2 / 3 页 · 共 45 项"
    );
  });
});
