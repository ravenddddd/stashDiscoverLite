// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const downloaderCheck = vi.hoisted(() => vi.fn());
vi.mock("@/api/downloader", () => ({
  downloaderCheck: (...args: unknown[]) => downloaderCheck(...args),
}));

const settings = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
  listeners: new Set<() => void>(),
}));
const writePluginSetting = vi.hoisted(() =>
  vi.fn(async (key: string, value: unknown) => {
    settings.value = { ...settings.value, [key]: value };
    for (const listener of settings.listeners) listener();
  })
);
vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: async () => settings.value,
  pluginSettingsSnapshot: () => settings.value,
  subscribePluginSettings: (listener: () => void) => {
    settings.listeners.add(listener);
    return () => settings.listeners.delete(listener);
  },
  writePluginSetting: (...args: [string, unknown]) =>
    writePluginSetting(...args),
}));

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { setPageActions } from "@/features/discover/context";
import { setDiscoverBridge } from "@/stores/discover-bridge";
import {
  DownloaderStatus,
  resetDownloaderStatusCache,
} from "@/features/settings/sources/downloader-status";
import { autoFingerprint } from "@/features/settings/sources/auto-check";

const toast = vi.hoisted(() => vi.fn());

function installActions(): void {
  setPageActions({
    render: vi.fn(),
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerformer: vi.fn(),
    toast,
    callGQL: vi.fn(),
  });
  setDiscoverBridge({
    boxes: () => [],
    reload: vi.fn(),
    toast,
  });
}

const OK = {
  state: "ok" as const,
  version: "v5.0.3",
  detail: { code: "qb.ready", params: { host: "qb:8080", version: "v5.0.3" } },
};
const FAIL = {
  state: "fail" as const,
  detail: { code: "common.unreachable", params: { host: "qb:8080" } },
};

const props: {
  type: string;
  url: string;
  username: string;
  password: string;
  on: boolean;
  manual?: boolean;
} = {
  type: "qbittorrent",
  url: "http://qb:8080",
  username: "u",
  password: "p",
  on: true,
};

const FINGERPRINT = autoFingerprint([
  props.type,
  props.url,
  props.username,
  props.password,
]);

function arm(fingerprint = FINGERPRINT): void {
  settings.value = {
    qbittorrentAutoCheck: { armed: true, config: fingerprint, at: Date.now() },
  };
}

function mount(overrides: Partial<typeof props> = {}) {
  return render(
    React.createElement(DownloaderStatus, { ...props, ...overrides })
  );
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

async function advance(ms = 800): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

function badge(view: ReturnType<typeof render>): string {
  return view.container.querySelector(".badge")?.textContent ?? "";
}

function button(view: ReturnType<typeof render>): HTMLElement | null {
  return view.container.querySelector(".sdl-dp-check-now");
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  resetDownloaderStatusCache();
  settings.value = {};
  installActions();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setPageActions(null);
});

describe("the downloader switch row's check", () => {
  it("draws nothing while the integration is off", () => {
    const view = mount({ on: false });
    expect(view.container.textContent).toBe("");
    expect(downloaderCheck).not.toHaveBeenCalled();
  });

  it("reads a disarmed check as failed when it has no test button", async () => {
    downloaderCheck.mockResolvedValue(OK);
    const view = mount({ manual: false });

    await settle();
    await advance();

    expect(badge(view)).toBe("No connection");
    expect(button(view)).toBeNull();
    expect(downloaderCheck).not.toHaveBeenCalled();
  });

  it("starts paused and never checks until the reader tests", async () => {
    downloaderCheck.mockResolvedValue(OK);
    const view = mount();

    await settle();
    await advance();

    expect(badge(view)).toBe("Auto-check paused — test manually");
    expect(button(view)?.textContent).toBe("Connection test");
    expect(downloaderCheck).not.toHaveBeenCalled();
  });

  it("a manual success arms the automatic check for these values", async () => {
    downloaderCheck.mockResolvedValue(OK);
    const view = mount();

    await settle();
    const test = button(view);
    expect(test).not.toBeNull();
    await act(async () => {
      if (test) fireEvent.click(test);
    });
    await settle();

    expect(downloaderCheck).toHaveBeenCalledTimes(1);
    expect(badge(view)).toBe("Connected");
    expect(writePluginSetting).toHaveBeenLastCalledWith(
      "qbittorrentAutoCheck",
      {
        armed: true,
        config: FINGERPRINT,
        at: expect.any(Number),
      }
    );

    // Arming must not spend a second login for the same configuration.
    await advance();
    expect(downloaderCheck).toHaveBeenCalledTimes(1);
  });

  it("checks on mount when these values were armed", async () => {
    arm();
    downloaderCheck.mockResolvedValue(OK);
    const view = mount();

    await settle();
    expect(badge(view)).toBe("Checking…");
    await advance();

    expect(downloaderCheck).toHaveBeenCalledWith({
      url: "http://qb:8080",
      username: "u",
      password: "p",
      type: "qbittorrent",
    });
    expect(badge(view)).toBe("Connected");
    expect(view.container.querySelector(".badge")?.getAttribute("title")).toBe(
      "Version: qBittorrent v5.0.3"
    );
    expect(toast).not.toHaveBeenCalled();
  });

  it("a failure disarms the automatic check", async () => {
    arm();
    downloaderCheck.mockResolvedValue(FAIL);
    const view = mount();

    await settle();
    await advance();

    expect(badge(view)).toBe("No connection");
    expect(view.container.querySelector(".badge-danger")).not.toBeNull();
    expect(writePluginSetting).toHaveBeenLastCalledWith(
      "qbittorrentAutoCheck",
      {
        armed: false,
        config: FINGERPRINT,
        at: expect.any(Number),
      }
    );
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("qBittorrent"), {
      variant: "danger",
    });
  });

  it("a changed value pauses the check without a request", async () => {
    arm();
    downloaderCheck.mockResolvedValue(OK);
    const view = mount({ password: "different" });

    await settle();
    await advance();

    expect(badge(view)).toBe("Auto-check paused — test manually");
    expect(downloaderCheck).not.toHaveBeenCalled();
  });

  it("a manual failure says why and stays paused", async () => {
    downloaderCheck.mockResolvedValue(FAIL);
    const view = mount();

    await settle();
    const test = button(view);
    await act(async () => {
      if (test) fireEvent.click(test);
    });
    await settle();

    expect(badge(view)).toBe("No connection");
    expect(view.container.querySelector(".badge")?.getAttribute("title")).toBe(
      "Can't reach qb:8080"
    );
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("qBittorrent"), {
      variant: "danger",
    });
    // Nothing to disarm: it was never armed.
    expect(writePluginSetting).not.toHaveBeenCalled();
  });

  it("fails without a request when the URL is empty", async () => {
    const view = mount({ url: "" });

    await settle();
    await advance();

    expect(downloaderCheck).not.toHaveBeenCalled();
    expect(badge(view)).toBe("No connection");
  });

  it("reuses a fresh answer instead of asking again", async () => {
    arm();
    downloaderCheck.mockResolvedValue(OK);
    const first = mount();
    await settle();
    await advance();
    expect(downloaderCheck).toHaveBeenCalledTimes(1);
    first.unmount();

    const second = mount();
    await settle();
    expect(badge(second)).toBe("Connected");
    await advance();
    expect(downloaderCheck).toHaveBeenCalledTimes(1);
  });

  it("uses the provider the row names", async () => {
    const transmission = {
      type: "transmission",
      url: "http://t:9091",
      username: "",
      password: "",
      on: true,
    };
    settings.value = {
      transmissionAutoCheck: {
        armed: true,
        config: autoFingerprint(["transmission", "http://t:9091", "", ""]),
        at: Date.now(),
      },
    };
    downloaderCheck.mockResolvedValue(OK);
    const view = mount(transmission);

    await settle();
    await advance();

    expect(downloaderCheck).toHaveBeenCalledWith({
      type: "transmission",
      url: "http://t:9091",
      username: "",
      password: "",
    });
    expect(badge(view)).toBe("Connected");
  });

  it("coalesces rapid changes into one request", async () => {
    arm(
      autoFingerprint([
        props.type,
        "http://b:8080",
        props.username,
        props.password,
      ])
    );
    downloaderCheck.mockResolvedValue(OK);
    const view = mount({ url: "http://a:8080" });
    await settle();
    view.rerender(
      React.createElement(DownloaderStatus, { ...props, url: "http://b:8080" })
    );

    await settle();
    await advance();

    expect(downloaderCheck).toHaveBeenCalledTimes(1);
    expect(downloaderCheck).toHaveBeenCalledWith({
      url: "http://b:8080",
      username: "u",
      password: "p",
      type: "qbittorrent",
    });
  });
});
