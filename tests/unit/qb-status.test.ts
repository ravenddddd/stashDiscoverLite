// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const qbittorrentCheck = vi.hoisted(() => vi.fn());
vi.mock("@/api/downloader", () => ({
  qbittorrentCheck: (...args: unknown[]) => qbittorrentCheck(...args),
}));

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { setPageActions } from "@/features/discover/context";
import {
  QbStatus,
  resetQbStatusCache,
} from "@/features/discover/views/qb-status";

const toast = vi.hoisted(() => vi.fn());

function installActions(): void {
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
    toast,
    callGQL: vi.fn(),
  });
}

const OK = {
  state: "ok" as const,
  detail: { code: "qb.ready", params: { host: "qb:8080", version: "v5.0.3" } },
};
const FAIL = {
  state: "fail" as const,
  detail: { code: "common.unreachable", params: { host: "qb:8080" } },
};

const props = {
  url: "http://qb:8080",
  username: "u",
  password: "p",
  type: "qbittorrent",
  on: true,
};

function mount(overrides: Partial<typeof props> = {}) {
  return render(React.createElement(QbStatus, { ...props, ...overrides }));
}

async function advance(ms = 800): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  resetQbStatusCache();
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
    expect(qbittorrentCheck).not.toHaveBeenCalled();
  });

  it("says it is checking, then shows the result", async () => {
    qbittorrentCheck.mockResolvedValue(OK);
    const view = mount();

    expect(view.container.textContent).toBe("Checking…");
    await advance();

    expect(qbittorrentCheck).toHaveBeenCalledWith({
      url: "http://qb:8080",
      username: "u",
      password: "p",
      type: "qbittorrent",
    });
    expect(view.container.textContent).toBe("Connected");
    expect(view.container.querySelector(".badge-success")).not.toBeNull();
    // A working integration stays quiet.
    expect(toast).not.toHaveBeenCalled();
  });

  it("shows a failure with the reason in the tooltip", async () => {
    qbittorrentCheck.mockResolvedValue(FAIL);
    const view = mount();

    await advance();

    expect(view.container.textContent).toBe("No connection");
    expect(view.container.querySelector(".badge-danger")).not.toBeNull();
    expect(view.container.querySelector(".badge")?.getAttribute("title")).toBe(
      "Can't reach qb:8080"
    );
    // …and says it out loud once.
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("qBittorrent"), {
      variant: "danger",
    });
  });

  it("says a failure once per configuration", async () => {
    qbittorrentCheck.mockResolvedValue(FAIL);
    const first = mount();
    await advance();
    expect(toast).toHaveBeenCalledTimes(1);
    first.unmount();

    mount();
    await advance();
    // The same broken values on the next visit stay quiet.
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("fails without a request when the URL is empty", async () => {
    const view = mount({ url: "" });

    await advance();

    expect(qbittorrentCheck).not.toHaveBeenCalled();
    expect(view.container.textContent).toBe("No connection");
  });

  it("reuses a fresh answer instead of asking again", async () => {
    qbittorrentCheck.mockResolvedValue(OK);
    const first = mount();
    await advance();
    expect(qbittorrentCheck).toHaveBeenCalledTimes(1);
    first.unmount();

    const second = mount();
    expect(second.container.textContent).toBe("Connected");
    await advance();
    expect(qbittorrentCheck).toHaveBeenCalledTimes(1);
  });

  it("coalesces rapid changes into one request", async () => {
    qbittorrentCheck.mockResolvedValue(OK);
    const view = mount({ url: "http://a:8080" });
    view.rerender(
      React.createElement(QbStatus, { ...props, url: "http://b:8080" })
    );

    await advance();

    expect(qbittorrentCheck).toHaveBeenCalledTimes(1);
    expect(qbittorrentCheck).toHaveBeenCalledWith({
      url: "http://b:8080",
      username: "u",
      password: "p",
      type: "qbittorrent",
    });
  });
});
