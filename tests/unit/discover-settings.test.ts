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

/**
 * The page is native-Bootstrap markup now, and jsdom has no Bootstrap
 * namespace; these stubs are the few components the page renders. The real
 * markup is covered by the browser.
 */
function StubCard(props: Record<string, unknown>): unknown {
  return React.createElement("div", { className: "card" }, props.children);
}

function StubButton(props: Record<string, unknown>): unknown {
  return React.createElement(
    "button",
    { type: "button", onClick: props.onClick, disabled: props.disabled },
    props.children
  );
}

function StubControl(props: Record<string, unknown>): unknown {
  const type = props.as === "select" ? "select" : props.type || "text";
  return React.createElement(
    type,
    {
      className: props.className,
      value: props.value,
      onChange: props.onChange,
      onBlur: props.onBlur,
      min: props.min,
      max: props.max,
      step: props.step,
    },
    props.children
  );
}

function StubSwitch(props: Record<string, unknown>): unknown {
  return React.createElement("input", {
    type: "checkbox",
    checked: props.checked,
    onChange: props.onChange,
  });
}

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
  (window as unknown as { PluginApi?: Record<string, unknown> }).PluginApi = {
    React,
    libraries: {
      Bootstrap: {
        Card: StubCard,
        Button: StubButton,
        Alert: StubCard,
        Form: { Control: StubControl, Switch: StubSwitch },
      },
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
