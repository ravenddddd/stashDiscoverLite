// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const jackettCheck = vi.hoisted(() => vi.fn());
vi.mock("@/api/jackett", () => ({
  jackettCheck: (...args: unknown[]) => jackettCheck(...args),
}));

const settings = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
}));
const writePluginSetting = vi.hoisted(() =>
  vi.fn(async (key: string, value: unknown) => {
    settings.value = { ...settings.value, [key]: value };
  })
);
vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: async () => settings.value,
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
} from "@/features/settings/indexer-status";
import { autoFingerprint } from "@/features/settings/auto-check";

const OK = {
  state: "ok" as const,
  detail: { code: "jackett.reachable", params: { host: "jackett:9117" } },
};
const FAIL = {
  state: "fail" as const,
  detail: { code: "common.unreachable", params: { host: "jackett:9117" } },
};

const props = { url: "http://j/graphql", apiKey: "k", on: true };
const FINGERPRINT = autoFingerprint([props.url, props.apiKey]);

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
  return view.container.querySelector(".sdr-dp-check-now");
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
    expect(jackettCheck).not.toHaveBeenCalled();
  });

  it("starts paused and never checks until the reader tests", async () => {
    jackettCheck.mockResolvedValue(OK);
    const view = mount();

    await settle();
    await advance();

    expect(badge(view)).toBe("Auto-check paused — test manually");
    expect(button(view)?.textContent).toBe("Test now");
    expect(jackettCheck).not.toHaveBeenCalled();
  });

  it("a manual success arms the automatic check for these values", async () => {
    jackettCheck.mockResolvedValue(OK);
    const view = mount();

    await settle();
    const test = button(view);
    await act(async () => {
      if (test) fireEvent.click(test);
    });
    await settle();

    expect(jackettCheck).toHaveBeenCalledWith({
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
    expect(jackettCheck).toHaveBeenCalledTimes(1);
  });

  it("checks on mount when these values were armed", async () => {
    arm();
    jackettCheck.mockResolvedValue(OK);
    const view = mount();

    await settle();
    expect(badge(view)).toBe("Checking…");
    await advance();

    expect(jackettCheck).toHaveBeenCalledWith({
      url: "http://j/graphql",
      key: "k",
    });
    expect(badge(view)).toBe("Connected");
    expect(view.container.querySelector(".badge-success")).not.toBeNull();
  });

  it("a failure disarms the automatic check", async () => {
    arm();
    jackettCheck.mockResolvedValue(FAIL);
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
    jackettCheck.mockResolvedValue(OK);
    const view = mount({ apiKey: "other" });

    await settle();
    await advance();

    expect(badge(view)).toBe("Auto-check paused — test manually");
    expect(jackettCheck).not.toHaveBeenCalled();
  });

  it("fails without a request when the values are empty", async () => {
    const view = mount({ url: "", apiKey: "" });

    await settle();
    await advance();

    expect(jackettCheck).not.toHaveBeenCalled();
    expect(badge(view)).toBe("No connection");
  });

  it("reuses a fresh answer instead of asking again", async () => {
    arm();
    jackettCheck.mockResolvedValue(OK);
    const first = mount();
    await settle();
    await advance();
    expect(jackettCheck).toHaveBeenCalledTimes(1);
    first.unmount();

    const second = mount();
    await settle();
    expect(badge(second)).toBe("Connected");
    await advance();
    expect(jackettCheck).toHaveBeenCalledTimes(1);
  });

  it("coalesces rapid changes into one request", async () => {
    arm(autoFingerprint(["http://b/graphql", props.apiKey]));
    jackettCheck.mockResolvedValue(OK);
    const view = mount({ url: "http://a/graphql" });
    await settle();
    view.rerender(
      React.createElement(IndexerStatus, { ...props, url: "http://b/graphql" })
    );

    await settle();
    await advance();

    expect(jackettCheck).toHaveBeenCalledTimes(1);
    expect(jackettCheck).toHaveBeenCalledWith({
      url: "http://b/graphql",
      key: "k",
    });
  });
});
