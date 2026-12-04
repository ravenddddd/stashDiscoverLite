// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { pageState } from "@/features/discover/state";
import { errText, StateBox } from "@/features/discover/ui/status";

beforeEach(() => {
  setLocale("");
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

describe("errText", () => {
  it("names the kind and appends the detail", () => {
    expect(errText({ sdlKind: "network", message: "ECONNREFUSED" })).toBe(
      "Unreachable — network error (ECONNREFUSED)"
    );
  });

  it("truncates a long detail", () => {
    const text = errText({ sdlKind: "parse", message: "x".repeat(400) });
    expect(text.length).toBeLessThan(240);
    expect(text).toContain("…");
  });

  it("handles the two special cases", () => {
    expect(errText(null)).toBe("Unknown error");
    expect(errText({ sdlKind: "no-box" })).toContain("No stash-box configured");
    expect(errText({ sdlKind: "nonsense" })).toBe("Unknown error");
    expect(errText({ message: "unknown" })).toBe("Unknown error");
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(errText({ sdlKind: "auth" })).toBe("鉴权失败：请检查该源的 API Key");
  });
});
