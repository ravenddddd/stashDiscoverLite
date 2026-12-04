// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { setLocale } from "@/lib/i18n";
import { setDiscoverBridge } from "@/stores/discover-bridge";

const store = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  writes: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/config/plugin-settings", () => ({
  pluginSettingsSnapshot: () => store.settings,
  readPluginSettings: () => Promise.resolve(store.settings),
  subscribePluginSettings: () => () => undefined,
  writePluginSettings: (patch: Record<string, unknown>) => {
    store.writes.push(patch);
    store.settings = { ...store.settings, ...patch };
    return Promise.resolve();
  },
  settingFlag: (value: unknown, fallback: boolean) => {
    if (typeof value === "boolean") return value;
    const text = String(value ?? "")
      .trim()
      .toLowerCase();
    if (!text) return fallback;
    return ["true", "1", "yes", "on"].includes(text);
  },
}));

const check = vi.hoisted(() => vi.fn());
vi.mock("@/api/whisparr", () => ({ whisparrCheck: check }));

import { WhisparrSettings } from "@/features/settings/sections/whisparr";

const CONFIGURED = {
  whisparrUrl: "http://whisparr.test:6969",
  whisparrApiKey: "k",
  whisparrQualityProfileId: "1",
  whisparrRootFolder: "/data/whisparr",
  whisparrStashPath: "/data",
};

const OK = {
  state: "ok",
  version: "3.6.6",
  quality_profiles: [{ id: 1, name: "HD" }],
  root_folders: [{ path: "/data/whisparr" }],
  health: [],
  mapping: { path: "/data", exists: true, in_library: true },
};

const toast = vi.fn();

beforeEach(() => {
  store.settings = {};
  store.writes = [];
  check.mockReset();
  toast.mockReset();
  installReactDom();
  setLocale("");
  setDiscoverBridge({
    boxes: () => [],
    setBoxes: () => undefined,
    reload: () => undefined,
    toast,
  });
});

afterEach(cleanup);

function mount(): HTMLElement {
  return render(React.createElement(WhisparrSettings)).container;
}

function testButton(container: HTMLElement): HTMLButtonElement {
  return [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Connection test"
  ) as HTMLButtonElement;
}

describe("the Whisparr card", () => {
  it("hides the options until the endpoint is filled", () => {
    const container = mount();
    expect(container.textContent).toContain("Whisparr URL");
    expect(container.textContent).not.toContain("Quality profile");
  });

  it("fills the selects from the check", async () => {
    store.settings = { ...CONFIGURED };
    check.mockResolvedValue(OK);
    const container = mount();
    await waitFor(() => expect(testButton(container)).toBeTruthy());
    fireEvent.click(testButton(container));
    await waitFor(() => {
      const options = [...container.querySelectorAll("option")].map(
        (option) => option.textContent
      );
      expect(options).toContain("HD");
      expect(options).toContain("/data/whisparr");
    });
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "http://whisparr.test:6969",
        apiKey: "k",
        qualityProfileId: "1",
      })
    );
  });

  it("shows a placeholder instead of the first option when nothing is chosen", async () => {
    store.settings = {
      whisparrUrl: "http://whisparr.test:6969",
      whisparrApiKey: "k",
    };
    check.mockResolvedValue(OK);
    const container = mount();
    await waitFor(() => expect(testButton(container)).toBeTruthy());
    fireEvent.click(testButton(container));
    await waitFor(() => {
      const select = container.querySelector("select") as HTMLSelectElement;
      expect(select.value).toBe("");
      expect(select.options[select.selectedIndex]?.textContent).toBe("Select…");
    });
  });

  it("toasts the reason a manual check failed", async () => {
    store.settings = { ...CONFIGURED };
    check.mockResolvedValue({
      state: "fail",
      detail: {
        code: "whisparr.versionUnsupported",
        params: { version: "2.3.0" },
      },
      hint: { code: "whisparr.versionUnsupportedHint", params: {} },
    });
    const container = mount();
    await waitFor(() => expect(testButton(container)).toBeTruthy());
    fireEvent.click(testButton(container));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const [message, options] = toast.mock.calls[0] ?? [];
    expect(String(message)).toContain("Connection check failed");
    expect(String(message)).toContain("Whisparr 2.3.0 is not v3");
    expect(options).toEqual({ variant: "danger" });
  });

  it("turns on only after a passing check", async () => {
    store.settings = { ...CONFIGURED };
    check.mockResolvedValue({ state: "fail" });
    const container = mount();
    await waitFor(() => expect(testButton(container)).toBeTruthy());
    const input = container.querySelector(
      "#sdl-whisparr-enabled"
    ) as HTMLInputElement;
    fireEvent.click(input);
    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(store.writes.some((patch) => patch.whisparrEnabled === true)).toBe(
      false
    );

    check.mockResolvedValue(OK);
    fireEvent.click(input);
    await waitFor(() =>
      expect(store.writes.some((patch) => patch.whisparrEnabled === true)).toBe(
        true
      )
    );
  });
});
