// @vitest-environment jsdom
/**
 * The settings page's connection switch rows: downloader and indexer.
 *
 * Both rows are one auto-check state machine around a "test now" button — off,
 * paused, armed for these values, disarmed by a failure — so the shared
 * behaviour is one parameterised suite. Each kind supplies its props, the
 * payload its check receives and the settings key that arms it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const downloaderCheck = vi.hoisted(() => vi.fn());
const indexerCheck = vi.hoisted(() => vi.fn());
vi.mock("@/api/downloader", () => ({
  downloaderCheck: (...args: unknown[]) => downloaderCheck(...args),
}));
vi.mock("@/api/indexers", () => ({
  indexerCheck: (...args: unknown[]) => indexerCheck(...args),
}));

const settings = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
}));
const writePluginSetting = vi.hoisted(() =>
  vi.fn(async (_key: string, _value: unknown) => undefined)
);
vi.mock("@/config/plugin-settings", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/config/plugin-settings")>();
  return {
    ...actual,
    readPluginSettings: async () => settings.value,
    writePluginSetting: (...args: [string, unknown]) =>
      writePluginSetting(...args),
  };
});

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { usePluginSettingsStore } from "@/config/plugin-settings";
import { setPageActions } from "@/features/core/context";
import { setDiscoverBridge } from "@/stores/discover-bridge";
import {
  DownloaderStatus,
  resetDownloaderStatusCache,
} from "@/features/settings/sources/downloader-status";
import {
  IndexerStatus,
  resetIndexerStatusCache,
} from "@/features/settings/sources/indexer-status";
import { autoFingerprint } from "@/features/settings/sources/auto-check";

const toast = vi.hoisted(() => vi.fn());

type Props = Record<string, unknown>;

type StatusComponent = (props: Record<string, unknown>) => unknown;

interface StatusKind {
  name: string;
  Component: StatusComponent;
  reset: () => void;
  check: ReturnType<typeof vi.fn>;
  props: Props;
  fingerprint: (props: Props) => string;
  expected: (props: Props) => Record<string, unknown>;
  ok: Record<string, unknown>;
  fail: Record<string, unknown>;
  emptyProps: Props;
  /** The tooltip when the values are missing, from the shared message. */
  missingTitle: string;
  changedProps: Props;
  assertConnected: (view: ReturnType<typeof render>) => void;
  alternate: { props: Props; expected: Record<string, unknown> };
}

const downloaderKind: StatusKind = {
  name: "downloader",
  Component: DownloaderStatus as unknown as StatusComponent,
  reset: resetDownloaderStatusCache,
  check: downloaderCheck,
  props: {
    type: "qbittorrent",
    url: "http://qb:8080",
    username: "u",
    password: "p",
    on: true,
  },
  fingerprint: (props) =>
    autoFingerprint([
      String(props.type),
      String(props.url),
      String(props.username),
      String(props.password),
    ]),
  expected: (props) => ({
    type: props.type,
    url: props.url,
    username: props.username,
    password: props.password,
  }),
  ok: {
    state: "ok",
    version: "v5.0.3",
    detail: {
      code: "common.ready",
      params: { host: "qb:8080", product: "qBittorrent", version: "v5.0.3" },
    },
  },
  fail: {
    state: "fail",
    detail: { code: "common.unreachable", params: { host: "qb:8080" } },
  },
  emptyProps: { url: "" },
  missingTitle: "qBittorrent URL or credentials are missing",
  changedProps: { password: "different" },
  assertConnected: (view) => {
    expect(view.container.querySelector(".badge")?.getAttribute("title")).toBe(
      "Version: qBittorrent v5.0.3"
    );
  },
  alternate: {
    props: {
      type: "transmission",
      url: "http://t:9091",
      username: "",
      password: "",
      on: true,
    },
    expected: {
      type: "transmission",
      url: "http://t:9091",
      username: "",
      password: "",
    },
  },
};

const indexerKind: StatusKind = {
  name: "indexer",
  Component: IndexerStatus as unknown as StatusComponent,
  reset: resetIndexerStatusCache,
  check: indexerCheck,
  props: {
    type: "jackett",
    url: "http://j/graphql",
    apiKey: "k",
    on: true,
  },
  fingerprint: (props) =>
    autoFingerprint([
      String(props.type),
      String(props.url),
      String(props.apiKey),
    ]),
  expected: (props) => ({
    type: props.type,
    url: props.url,
    key: props.apiKey,
  }),
  ok: {
    state: "ok",
    detail: { code: "common.reachable", params: { host: "jackett:9117" } },
  },
  fail: {
    state: "fail",
    detail: { code: "common.unreachable", params: { host: "jackett:9117" } },
  },
  emptyProps: { url: "", apiKey: "" },
  missingTitle: "Jackett URL or credentials are missing",
  changedProps: { apiKey: "other" },
  assertConnected: (view) => {
    expect(view.container.querySelector(".badge-success")).not.toBeNull();
  },
  alternate: {
    props: { type: "prowlarr", url: "http://p:9696", apiKey: "pk" },
    expected: { type: "prowlarr", url: "http://p:9696", key: "pk" },
  },
};

const kinds: StatusKind[] = [downloaderKind, indexerKind];

function installActions(): void {
  setPageActions({
    render: vi.fn(),
    switchView: vi.fn(),
    ensureData: vi.fn(),
    openPerformerFilter: vi.fn(),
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

function applySettings(next: Record<string, unknown>): void {
  settings.value = next;
  usePluginSettingsStore.setState({ settings: next });
}

function arm(kind: StatusKind, props: Props = kind.props): void {
  applySettings({
    [`${String(props.type)}AutoCheck`]: {
      armed: true,
      config: kind.fingerprint(props),
      at: Date.now(),
    },
  });
}

function mount(kind: StatusKind, overrides: Props = {}) {
  return render(
    React.createElement(kind.Component, { ...kind.props, ...overrides })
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
  applySettings({});
  writePluginSetting.mockImplementation(async (key, value) => {
    applySettings({ ...settings.value, [key]: value });
  });
  installActions();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setPageActions(null);
});

describe.each(kinds)("the $name switch row's check", (kind) => {
  beforeEach(() => {
    kind.reset();
  });

  it("draws nothing while the provider is off", () => {
    const view = mount(kind, { on: false });
    expect(view.container.textContent).toBe("");
    expect(kind.check).not.toHaveBeenCalled();
  });

  it("reads a disarmed check as failed when it has no test button", async () => {
    kind.check.mockResolvedValue(kind.ok);
    const view = mount(kind, { manual: false });

    await settle();
    await advance();

    expect(badge(view)).toBe("No connection");
    expect(button(view)).toBeNull();
    expect(kind.check).not.toHaveBeenCalled();
  });

  it("starts paused and never checks until the reader tests", async () => {
    kind.check.mockResolvedValue(kind.ok);
    const view = mount(kind);

    await settle();
    await advance();

    expect(badge(view)).toBe("No connection");
    expect(button(view)?.textContent).toBe("Connection test");
    expect(kind.check).not.toHaveBeenCalled();
  });

  it("a manual success arms the automatic check for these values", async () => {
    kind.check.mockResolvedValue(kind.ok);
    const view = mount(kind);

    await settle();
    const test = button(view);
    expect(test).not.toBeNull();
    await act(async () => {
      if (test) fireEvent.click(test);
    });
    await settle();

    expect(kind.check).toHaveBeenCalledTimes(1);
    expect(kind.check).toHaveBeenCalledWith(kind.expected(kind.props));
    expect(badge(view)).toBe("Connected");
    kind.assertConnected(view);
    expect(writePluginSetting).toHaveBeenLastCalledWith(
      `${String(kind.props.type)}AutoCheck`,
      {
        armed: true,
        config: kind.fingerprint(kind.props),
        at: expect.any(Number),
      }
    );

    // Arming must not spend a second login for the same configuration.
    await advance();
    expect(kind.check).toHaveBeenCalledTimes(1);
  });

  it("checks on mount when these values were armed", async () => {
    arm(kind);
    kind.check.mockResolvedValue(kind.ok);
    const view = mount(kind);

    await settle();
    expect(badge(view)).toBe("Checking…");
    await advance();

    expect(kind.check).toHaveBeenCalledWith(kind.expected(kind.props));
    expect(badge(view)).toBe("Connected");
    kind.assertConnected(view);
  });

  it("a failure disarms the automatic check", async () => {
    arm(kind);
    kind.check.mockResolvedValue(kind.fail);
    const view = mount(kind);

    await settle();
    await advance();

    expect(badge(view)).toBe("No connection");
    expect(view.container.querySelector(".badge-danger")).not.toBeNull();
    expect(writePluginSetting).toHaveBeenLastCalledWith(
      `${String(kind.props.type)}AutoCheck`,
      {
        armed: false,
        config: kind.fingerprint(kind.props),
        at: expect.any(Number),
      }
    );
  });

  it("a changed credential pauses the check without a request", async () => {
    arm(kind);
    kind.check.mockResolvedValue(kind.ok);
    const view = mount(kind, kind.changedProps);

    await settle();
    await advance();

    expect(badge(view)).toBe("No connection");
    expect(kind.check).not.toHaveBeenCalled();
  });

  it("fails without a request when the values are empty", async () => {
    const view = mount(kind, kind.emptyProps);

    await settle();
    await advance();

    expect(kind.check).not.toHaveBeenCalled();
    expect(badge(view)).toBe("No connection");
    expect(view.container.querySelector(".badge")?.getAttribute("title")).toBe(
      kind.missingTitle
    );
  });

  it("reuses a fresh answer instead of asking again", async () => {
    arm(kind);
    kind.check.mockResolvedValue(kind.ok);
    const first = mount(kind);
    await settle();
    await advance();
    expect(kind.check).toHaveBeenCalledTimes(1);
    first.unmount();

    const second = mount(kind);
    await settle();
    expect(badge(second)).toBe("Connected");
    await advance();
    expect(kind.check).toHaveBeenCalledTimes(1);
  });

  it("uses the provider the row names", async () => {
    const { props, expected } = kind.alternate;
    arm(kind, props);
    kind.check.mockResolvedValue(kind.ok);
    const view = mount(kind, props);

    await settle();
    await advance();

    expect(kind.check).toHaveBeenCalledWith(expected);
    expect(badge(view)).toBe("Connected");
  });

  it("coalesces rapid changes into one request", async () => {
    const changed = { ...kind.props, url: "http://b:8080" };
    arm(kind, changed);
    kind.check.mockResolvedValue(kind.ok);
    const view = mount(kind, { url: "http://a:8080" });
    await settle();
    view.rerender(
      React.createElement(kind.Component, {
        ...kind.props,
        url: "http://b:8080",
      })
    );

    await settle();
    await advance();

    expect(kind.check).toHaveBeenCalledTimes(1);
    expect(kind.check).toHaveBeenCalledWith(kind.expected(changed));
  });
});

describe("the downloader row's own failure", () => {
  it("a manual failure says why, stays paused and toasts", async () => {
    downloaderCheck.mockResolvedValue(downloaderKind.fail);
    const view = mount(downloaderKind);

    await settle();
    const test = button(view);
    await act(async () => {
      if (test) fireEvent.click(test);
    });
    await settle();

    expect(badge(view)).toBe("No connection");
    expect(view.container.querySelector(".badge")?.getAttribute("title")).toBe(
      "Cannot reach qb:8080"
    );
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("qBittorrent"), {
      variant: "danger",
    });
    // Nothing to disarm: it was never armed.
    expect(writePluginSetting).not.toHaveBeenCalled();
  });
});

describe("the indexer row's keyless provider", () => {
  it("checks a keyless Prowlarr", async () => {
    const keyless = {
      type: "prowlarr",
      url: "http://p:9696",
      apiKey: "",
      on: true,
    };
    arm(indexerKind, keyless);
    indexerCheck.mockResolvedValue(indexerKind.ok);
    const view = mount(indexerKind, keyless);

    await settle();
    await advance();

    expect(indexerCheck).toHaveBeenCalledWith({
      type: "prowlarr",
      url: "http://p:9696",
      key: "",
    });
    expect(badge(view)).toBe("Connected");
  });
});
