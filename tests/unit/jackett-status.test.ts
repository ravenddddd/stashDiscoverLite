// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const jackettCheck = vi.hoisted(() => vi.fn());
vi.mock("@/api/jackett", () => ({
  jackettCheck: (...args: unknown[]) => jackettCheck(...args),
}));

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";
import {
  JackettStatus,
  resetJackettStatusCache,
} from "@/features/discover/views/jackett-status";

const OK = {
  state: "ok" as const,
  detail: { code: "jackett.reachable", params: { host: "jackett:9117" } },
};
const FAIL = {
  state: "fail" as const,
  detail: { code: "common.unreachable", params: { host: "jackett:9117" } },
};

function mount(props: { url: string; apiKey: string; on: boolean }) {
  return render(React.createElement(JackettStatus, props));
}

async function advance(ms = 800): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  resetJackettStatusCache();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the Jackett switch row's check", () => {
  it("draws nothing while the integration is off", () => {
    const view = mount({ url: "http://j/graphql", apiKey: "k", on: false });
    expect(view.container.textContent).toBe("");
    expect(jackettCheck).not.toHaveBeenCalled();
  });

  it("says it is checking, then shows the result", async () => {
    jackettCheck.mockResolvedValue(OK);
    const view = mount({ url: "http://j/graphql", apiKey: "k", on: true });

    expect(view.container.textContent).toBe("Checking…");
    await advance();

    expect(jackettCheck).toHaveBeenCalledWith({
      url: "http://j/graphql",
      key: "k",
    });
    expect(view.container.textContent).toBe("Connected");
    expect(view.container.querySelector(".badge-success")).not.toBeNull();
  });

  it("shows a failure with the reason in the tooltip", async () => {
    jackettCheck.mockResolvedValue(FAIL);
    const view = mount({ url: "http://j/graphql", apiKey: "k", on: true });

    await advance();

    expect(view.container.textContent).toBe("No connection");
    expect(view.container.querySelector(".badge-danger")).not.toBeNull();
    expect(view.container.querySelector(".badge")?.getAttribute("title")).toBe(
      "Can't reach jackett:9117"
    );
  });

  it("fails without a request when the values are empty", async () => {
    const view = mount({ url: "", apiKey: "", on: true });

    await advance();

    expect(jackettCheck).not.toHaveBeenCalled();
    expect(view.container.textContent).toBe("No connection");
  });

  it("reuses a fresh answer instead of asking again", async () => {
    jackettCheck.mockResolvedValue(OK);
    const first = mount({ url: "http://j/graphql", apiKey: "k", on: true });
    await advance();
    expect(jackettCheck).toHaveBeenCalledTimes(1);
    first.unmount();

    const second = mount({ url: "http://j/graphql", apiKey: "k", on: true });
    // A cache hit is drawn at once, without waiting for the debounce.
    expect(second.container.textContent).toBe("Connected");
    await advance();
    expect(jackettCheck).toHaveBeenCalledTimes(1);
  });

  it("coalesces rapid changes into one request", async () => {
    jackettCheck.mockResolvedValue(OK);
    const view = mount({ url: "http://a/graphql", apiKey: "k", on: true });
    view.rerender(
      React.createElement(JackettStatus, {
        url: "http://b/graphql",
        apiKey: "k",
        on: true,
      })
    );

    await advance();

    expect(jackettCheck).toHaveBeenCalledTimes(1);
    expect(jackettCheck).toHaveBeenCalledWith({
      url: "http://b/graphql",
      key: "k",
    });
  });
});
