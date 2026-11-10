// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { pageState } from "@/features/discover/state";
import {
  errText,
  loadingText,
  prefetchLimit,
  StateBox,
} from "@/features/discover/ui/status";
import { useRowTrim } from "@/features/discover/ui/row-trim";

function StubSpinner(): unknown {
  return React.createElement("span", { className: "spinner-border" });
}

function StubAlert(props: Record<string, unknown>): unknown {
  return React.createElement("div", { className: "alert" }, props.children);
}

function StubAlertHeading(props: Record<string, unknown>): unknown {
  return React.createElement("div", null, props.children);
}

function StubButton(props: Record<string, unknown>): unknown {
  return React.createElement(
    "button",
    { type: "button", onClick: props.onClick },
    props.children
  );
}

beforeEach(() => {
  setLocale("");
  (window as unknown as { PluginApi?: Record<string, unknown> }).PluginApi = {
    React,
    libraries: {
      Bootstrap: {
        Spinner: StubSpinner,
        Alert: Object.assign(StubAlert, { Heading: StubAlertHeading }),
        Button: StubButton,
      },
    },
  };
  pageState.progress = null;
  pageState.refs.content = null;
});

afterEach(() => {
  cleanup();
  setLocale("");
});

function mountBox(props: Record<string, unknown>): HTMLElement {
  return render(React.createElement(StateBox, props)).container;
}

describe("StateBox", () => {
  it("shows loading dots and the default words", () => {
    const box = mountBox({ kind: "loading" });
    expect(box.querySelector(".LoadingIndicator")).not.toBeNull();
    expect(box.textContent).toContain("Loading…");
  });

  it("shows an error and runs the retry", () => {
    const retry = vi.fn();
    const box = mountBox({ kind: "error", message: "boom", retry });
    expect(box.textContent).toContain("boom");
    fireEvent.click(box.querySelector("button") as Element);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("has words for an empty state, and a message overrides them", () => {
    expect(mountBox({ kind: "empty" }).textContent).toBe("Nothing here yet");
    expect(
      mountBox({ kind: "empty", message: "No unowned new scenes" }).textContent
    ).toBe("No unowned new scenes");
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    const box = mountBox({ kind: "error", retry: () => undefined });
    expect(box.textContent).toContain("加载失败");
    expect(box.textContent).toContain("重试");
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

describe("useRowTrim", () => {
  /** jsdom has no layout: `offsetTop` reads the attribute instead. */
  function Trimmed(props: { rows: number }): unknown {
    const ref = useRowTrim(props.rows);
    return React.createElement(
      "div",
      { ref },
      [0, 0, 0, 10, 10, 10, 20, 20, 20].map((top, index) =>
        React.createElement("div", {
          key: index,
          "data-top": String(top),
        })
      )
    );
  }

  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "offsetTop", {
      configurable: true,
      get(this: HTMLElement) {
        return Number(this.getAttribute("data-top") || 0);
      },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "offsetTop");
  });

  it("keeps the requested number of layout rows", () => {
    const container = render(
      React.createElement(Trimmed, { rows: 2 })
    ).container;
    const children = [
      ...container.firstElementChild!.children,
    ] as HTMLElement[];
    expect(
      children.filter((child) => child.style.display !== "none")
    ).toHaveLength(6);
  });

  it("leaves a grid that already fits", () => {
    const container = render(
      React.createElement(Trimmed, { rows: 3 })
    ).container;
    const children = [
      ...container.firstElementChild!.children,
    ] as HTMLElement[];
    expect(children.every((child) => child.style.display !== "none")).toBe(
      true
    );
  });
});
