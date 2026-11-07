// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { pageState } from "@/discover/state";
import {
  errText,
  loadingText,
  prefetchLimit,
  stateBox,
  trimRows,
} from "@/discover/ui/status";

beforeEach(() => {
  setLocale("");
  pageState.progress = null;
  pageState.refs.content = null;
});

afterEach(() => setLocale(""));

describe("stateBox", () => {
  it("shows loading dots and the default words", () => {
    const box = stateBox("loading");
    expect(box.querySelector(".sdr-dp-loading-dots")).not.toBeNull();
    expect(box.textContent).toContain("Loading…");
  });

  it("shows an error and runs the retry", () => {
    const retry = vi.fn();
    const box = stateBox("error", "boom", retry);
    expect(box.textContent).toContain("boom");
    (box.querySelector(".sdr-dp-retry") as HTMLButtonElement).click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("has words for an empty state, and a message overrides them", () => {
    expect(stateBox("empty").textContent).toBe("Nothing here yet");
    expect(stateBox("empty", "No unowned new scenes").textContent).toBe(
      "No unowned new scenes"
    );
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(stateBox("error").textContent).toContain("加载失败");
    expect(stateBox("error").textContent).toContain("重试");
  });
});

describe("loadingText", () => {
  it("is silent without progress", () => {
    expect(loadingText()).toBeNull();
    pageState.progress = { done: 3, total: 3 };
    expect(loadingText()).toBeNull();
    pageState.progress = { done: 1, total: 1 };
    expect(loadingText()).toBeNull();
  });

  it("counts the batches", () => {
    pageState.progress = { done: 2, total: 5 };
    expect(loadingText()).toBe("Loading… 2/5 batches");
    setLocale("zh-CN");
    expect(loadingText()).toBe("加载中… 2/5 批");
  });
});

describe("errText", () => {
  it("names the kind and appends the detail", () => {
    expect(errText({ sdrKind: "network", message: "ECONNREFUSED" })).toBe(
      "Unreachable — network error (ECONNREFUSED)"
    );
  });

  it("truncates a long detail", () => {
    const text = errText({ sdrKind: "parse", message: "x".repeat(400) });
    expect(text.length).toBeLessThan(240);
    expect(text).toContain("…");
  });

  it("handles the two special cases", () => {
    expect(errText(null)).toBe("Unknown error");
    expect(errText({ sdrKind: "no-box" })).toContain("No stash-box configured");
    expect(errText({ sdrKind: "nonsense" })).toBe("Unknown error");
    expect(errText({ message: "unknown" })).toBe("Unknown error");
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(errText({ sdrKind: "auth" })).toBe("鉴权失败：请检查该源的 API Key");
  });
});

describe("prefetchLimit", () => {
  it("estimates columns from the content width", () => {
    pageState.refs.content = null; // 1200px → 7 columns
    expect(prefetchLimit(2)).toBe(2 * 7 + 2);
    pageState.refs.content = { clientWidth: 400 } as HTMLElement;
    expect(prefetchLimit(1)).toBe(1 * 3 + 2);
  });
});

describe("trimRows", () => {
  function grid(offsets: number[]): HTMLElement {
    const node = document.createElement("div");
    for (const offset of offsets) {
      const child = document.createElement("div");
      Object.defineProperty(child, "offsetTop", { value: offset });
      node.appendChild(child);
    }
    return node;
  }

  it("keeps the requested number of layout rows", () => {
    const node = grid([0, 0, 0, 10, 10, 10, 20, 20, 20]);
    trimRows(node, 2);
    expect(node.children).toHaveLength(6);
  });

  it("leaves a grid that already fits", () => {
    const node = grid([0, 0]);
    trimRows(node, 3);
    expect(node.children).toHaveLength(2);
    trimRows(null, 1);
  });
});
