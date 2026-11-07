// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { setPageActions } from "@/discover/context";
import { LS_PREFIX, pageState } from "@/discover/state";
import { SettingsView } from "@/discover/views/settings";

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  pageState.boxes = [];
  (window as unknown as { SDR?: unknown }).SDR = {
    dpIgnore: {
      count: () => ({ scenes: 0, performers: 0 }),
      performers: () => ({}),
      scenes: () => ({}),
    },
  };
  installReactDom();
  setPageActions({
    render: vi.fn(),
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
});

function render(): HTMLElement {
  return renderTree(React.createElement(SettingsView)).container;
}

describe("renderSettings", () => {
  it("renders every section with catalog labels", () => {
    const content = render();
    const text = content.textContent || "";
    expect(text).toContain("General");
    expect(text).toContain("Scene card badges");
    expect(text).toContain("Display limits");
    // The module labels come from the catalog, not from a missing `en` field.
    expect(text).toContain("Performers with releases");
    expect(text).toContain("Studio releases");
  });

  it("clears the stored preferences on reset", () => {
    localStorage.setItem(
      `${LS_PREFIX}prefs`,
      JSON.stringify({ perPage: 48, mode: "list" })
    );
    const content = render();
    const reset = [...content.querySelectorAll("button")].find(
      (button) => button.textContent === "Reset to defaults"
    );
    expect(reset).toBeDefined();
    (reset as HTMLButtonElement).click();
    expect(localStorage.getItem(`${LS_PREFIX}prefs`)).toBeNull();
  });
});
