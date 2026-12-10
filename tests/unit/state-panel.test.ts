// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { errText } from "@/lib/failure-text";
import { StatePanel } from "@/ui/scene-list/state-panel";
import {
  clearNativeMessages,
  installNativeMessages,
} from "./helpers/native-messages";

beforeEach(() => {
  setLocale("");
  installNativeMessages();
});

afterEach(() => {
  cleanup();
  setLocale("");
  clearNativeMessages();
});

function mountBox(props: Record<string, unknown>): HTMLElement {
  return render(React.createElement(StatePanel, props)).container;
}

describe("StatePanel", () => {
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
  /** The rejection `callGQL` produces: the errors array, stringified. */
  const wire = (code: string, params: Record<string, string | number>) =>
    new Error(JSON.stringify([{ message: JSON.stringify({ code, params }) }]));

  it("names a missing stash-box", () => {
    expect(errText({ sdlKind: "no-box" })).toContain("No stash-box configured");
  });

  it("turns the backend's wire message into a sentence", () => {
    expect(errText(wire("common.unreachable", { host: "box.test" }))).toBe(
      "Cannot reach box.test"
    );
  });

  it("shows an unexpected failure as its own text", () => {
    expect(errText(new Error("ValueError: boom"))).toBe("ValueError: boom");
  });

  it("has no words for a missing error", () => {
    // The panel draws its own default when the message is empty.
    expect(errText(null)).toBe("");
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(errText(wire("common.unreachable", { host: "box.test" }))).toBe(
      "无法连接到 box.test"
    );
  });
});
