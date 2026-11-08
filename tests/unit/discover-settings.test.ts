// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import { installReactDom } from "./helpers/react-dom";
import { resetPluginSettingsCache } from "@/config/plugin-settings";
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
  resetPluginSettingsCache();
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
    openPerformer: vi.fn(),
    ignoredPerformers: () => ({}),
    layoutCards: vi.fn(),
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

function render(): HTMLElement {
  return renderTree(React.createElement(SettingsView)).container;
}

/** The plugin settings the page reads (Stash's `configuration.plugins` map). */
function stubSettings(settings: Record<string, unknown>): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      json: async () => ({
        data: {
          configuration: {
            plugins: { "stashDiscover-ravend": settings },
          },
        },
      }),
    }))
  );
}

/** Renders and lets the settings read settle. */
async function renderLoaded(): Promise<HTMLElement> {
  let content: HTMLElement | null = null;
  await act(async () => {
    content = render();
    await Promise.resolve();
    await Promise.resolve();
  });
  return content as unknown as HTMLElement;
}

describe("renderSettings", () => {
  it("renders every section with catalog labels", () => {
    const content = render();
    const text = content.textContent || "";
    expect(text).toContain("Plugin settings");
    expect(text).toContain("Jackett and downloader");
    expect(text).toContain("Background sync");
    // The module labels come from the catalog, not from a missing `en` field.
    expect(text).toContain("Sync now");
    expect(text).toContain("Scan all subscriptions");
  });

  it("keeps the integration fields hidden while their switch is off", async () => {
    const content = await renderLoaded();
    const headings = [...content.querySelectorAll("h3")].map((node) =>
      node.textContent?.trim()
    );
    expect(headings).toContain("Jackett");
    expect(headings).toContain("Downloader");
    // Nothing configured: both start off, and the fields follow the switches.
    expect(headings).not.toContain("Jackett URL");
    expect(headings).not.toContain("Downloader URL");
  });

  it("offers the downloader type as a select, not free text", async () => {
    // Configured: the downloader switch defaults to on and its rows appear.
    stubSettings({ downloaderUrl: "http://qb:8080" });
    const content = await renderLoaded();
    const downloader = [...content.querySelectorAll("select")].find((node) =>
      node.textContent?.includes("qBittorrent")
    );
    expect(downloader).toBeDefined();
    expect(downloader?.querySelectorAll("option")).toHaveLength(1);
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
