// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const indexerCheck = vi.hoisted(() => vi.fn());
vi.mock("@/api/indexers", () => ({
  indexerCheck: (...args: unknown[]) => indexerCheck(...args),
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
import {
  IndexerStatus,
  resetIndexerStatusCache,
} from "@/features/settings/sources/indexer-status";
import { autoFingerprint } from "@/features/settings/sources/auto-check";

const OK = {
  state: "ok" as const,
  detail: { code: "jackett.reachable", params: { host: "jackett:9117" } },
};
const FAIL = {
  state: "fail" as const,
  detail: { code: "common.unreachable", params: { host: "jackett:9117" } },
};

const props: {
  type: string;
  url: string;
  apiKey: string;
  on: boolean;
  manual?: boolean;
} = {
  type: "jackett",
  url: "http://j/graphql",
  apiKey: "k",
  on: true,
};
const FINGERPRINT = autoFingerprint([props.type, props.url, props.apiKey]);

function arm(fingerprint = FINGERPRINT): void {
  settings.value = {
    jackettAutoCheck: { armed: true, config: fingerprint, at: Date.now() },
  };
}

function mount(overrides: Partial<typeof props> = {}) {
  return render(React.createElement(IndexerStatus, { ...props, ...overrides }));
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
  resetIndexerStatusCache();
  settings.value = {};
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the indexer switch row's check", () => {
  it("draws nothing while the integration is off", () => {
    const view = mount({ on: false });
    expect(view.container.textContent).toBe("");
    expect(indexerCheck).not.toHaveBeenCalled();
  });

  it("reads a disarmed check as failed when it has no test button", async () => {
    indexerCheck.mockResolvedValue(OK);
    const view = mount({ manual: false });

    await settle();
    await advance();

    expect(badge(view)).toBe("No connection");
    expect(button(view)).toBeNull();
    expect(indexerCheck).not.toHaveBeenCalled();
  });

  it("starts paused and never checks until the reader tests", async () => {
    indexerCheck.mockResolvedValue(OK);
    const view = mount();

    await settle();
    await advance();

    expect(badge(view)).toBe("Auto-check paused — test manually");
    expect(button(view)?.textContent).toBe("Connection test");
    expect(indexerCheck).not.toHaveBeenCalled();
  });

  it("a manual success arms the automatic check for these values", async () => {
    indexerCheck.mockResolvedValue(OK);
    const view = mount();

    await settle();
    const test = button(view);
    await act(async () => {
      if (test) fireEvent.click(test);
    });
    await settle();

    expect(indexerCheck).toHaveBeenCalledWith({
      type: "jackett",
      url: "http://j/graphql",
      key: "k",
    });
    expect(badge(view)).toBe("Connected");
    expect(writePluginSetting).toHaveBeenLastCalledWith("jackettAutoCheck", {
      armed: true,
      config: FINGERPRINT,
      at: expect.any(Number),
    });

    await advance();
    expect(indexerCheck).toHaveBeenCalledTimes(1);
  });

  it("checks on mount when these values were armed", async () => {
    arm();
    indexerCheck.mockResolvedValue(OK);
    const view = mount();

    await settle();
    expect(badge(view)).toBe("Checking…");
    await advance();

    expect(indexerCheck).toHaveBeenCalledWith({
      type: "jackett",
      url: "http://j/graphql",
      key: "k",
    });
    expect(badge(view)).toBe("Connected");
    expect(view.container.querySelector(".badge-success")).not.toBeNull();
  });

  it("a failure disarms the automatic check", async () => {
    arm();
    indexerCheck.mockResolvedValue(FAIL);
    const view = mount();

    await settle();
    await advance();

    expect(badge(view)).toBe("No connection");
    expect(view.container.querySelector(".badge-danger")).not.toBeNull();
    expect(view.container.querySelector(".badge")?.getAttribute("title")).toBe(
      "Can't reach jackett:9117"
    );
    expect(writePluginSetting).toHaveBeenLastCalledWith("jackettAutoCheck", {
      armed: false,
      config: FINGERPRINT,
      at: expect.any(Number),
    });
  });

  it("a changed key pauses the check without a request", async () => {
    arm();
    indexerCheck.mockResolvedValue(OK);
    const view = mount({ apiKey: "other" });

    await settle();
    await advance();

    expect(badge(view)).toBe("Auto-check paused — test manually");
    expect(indexerCheck).not.toHaveBeenCalled();
  });

  it("fails without a request when the values are empty", async () => {
    const view = mount({ url: "", apiKey: "" });

    await settle();
    await advance();

    expect(indexerCheck).not.toHaveBeenCalled();
    expect(badge(view)).toBe("No connection");
  });

  it("reuses a fresh answer instead of asking again", async () => {
    arm();
    indexerCheck.mockResolvedValue(OK);
    const first = mount();
    await settle();
    await advance();
    expect(indexerCheck).toHaveBeenCalledTimes(1);
    first.unmount();

    const second = mount();
    await settle();
    expect(badge(second)).toBe("Connected");
    await advance();
    expect(indexerCheck).toHaveBeenCalledTimes(1);
  });

  it("checks with the provider the row names", async () => {
    indexerCheck.mockResolvedValue(OK);
    const view = mount({
      type: "prowlarr",
      url: "http://p:9696",
      apiKey: "pk",
    });

    await settle();
    const test = button(view);
    await act(async () => {
      if (test) fireEvent.click(test);
    });
    await settle();

    expect(indexerCheck).toHaveBeenCalledWith({
      type: "prowlarr",
      url: "http://p:9696",
      key: "pk",
    });
    expect(writePluginSetting).toHaveBeenLastCalledWith("prowlarrAutoCheck", {
      armed: true,
      config: autoFingerprint(["prowlarr", "http://p:9696", "pk"]),
      at: expect.any(Number),
    });
  });

  it("checks a keyless Prowlarr", async () => {
    const keyless = {
      type: "prowlarr",
      url: "http://p:9696",
      apiKey: "",
      on: true,
    };
    settings.value = {
      prowlarrAutoCheck: {
        armed: true,
        config: autoFingerprint(["prowlarr", keyless.url, keyless.apiKey]),
        at: Date.now(),
      },
    };
    indexerCheck.mockResolvedValue(OK);
    const view = mount(keyless);

    await settle();
    await advance();

    expect(indexerCheck).toHaveBeenCalledWith({
      type: "prowlarr",
      url: "http://p:9696",
      key: "",
    });
    expect(badge(view)).toBe("Connected");
  });

  it("coalesces rapid changes into one request", async () => {
    arm(autoFingerprint(["jackett", "http://b/graphql", props.apiKey]));
    indexerCheck.mockResolvedValue(OK);
    const view = mount({ url: "http://a/graphql" });
    await settle();
    view.rerender(
      React.createElement(IndexerStatus, { ...props, url: "http://b/graphql" })
    );

    await settle();
    await advance();

    expect(indexerCheck).toHaveBeenCalledTimes(1);
    expect(indexerCheck).toHaveBeenCalledWith({
      type: "jackett",
      url: "http://b/graphql",
      key: "k",
    });
  });
});
