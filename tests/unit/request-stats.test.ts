// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { RequestStatsSection } from "@/discover/views/request-stats";

vi.mock("@/api/stats", () => {
  const stats = {
    summary: {
      day: {
        requests: 7,
        errors: 1,
        retries: 2,
        ratelimit: 3,
        bytes: 2048,
        returned: 120,
        avg_duration_ms: 210.4,
      },
      week: {
        requests: 40,
        errors: 2,
        retries: 5,
        ratelimit: 6,
        bytes: 8192,
        returned: 900,
        avg_duration_ms: 190,
      },
      busiest_minute: 4,
      retention_ms: 604800000,
    },
    by_endpoint: [
      {
        endpoint: "https://javstash.org/graphql",
        day: 7,
        week: 40,
        errors: 1,
        bytes: 2048,
        returned: 120,
        avg_duration_ms: 210,
      },
    ],
    by_op: [
      {
        op: "queryScenes",
        requests: 6,
        errors: 0,
        avg_duration_ms: 200,
        avg_per_page: 100,
        avg_returned: 98.5,
        returned: 591,
        total: 1234,
      },
      {
        op: "findScene",
        requests: 1,
        errors: 1,
        avg_duration_ms: 300,
        avg_per_page: null,
        avg_returned: 0,
        returned: 0,
        total: 0,
      },
    ],
    by_caller: [
      {
        caller: "task sync",
        requests: 5,
        errors: 0,
        returned: 500,
        bytes: 4096,
      },
    ],
    hourly: [
      {
        hour: Math.floor(Date.now() / 3600000) * 3600000,
        endpoint: "https://javstash.org/graphql",
        requests: 3,
        returned: 300,
      },
    ],
    page_sizes: [{ per_page: 100, requests: 5 }],
    failures: [
      {
        at: Date.now(),
        endpoint: "https://javstash.org/graphql",
        op: "findScene",
        caller: "box.profile",
        status: 500,
        outcome: "http",
        error: "HTTP 500: boom",
      },
    ],
  };
  return { readRequestStats: () => Promise.resolve(stats) };
});

vi.mock("@/config/boxes", () => ({
  getStashBoxes: () =>
    Promise.resolve([
      { name: "JavStash", endpoint: "https://javstash.org/graphql" },
    ]),
}));

beforeEach(() => {
  setLocale("");
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

async function mount(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(React.createElement(RequestStatsSection)).container;
    // Stats and the box names both answer on the next microtask.
    await Promise.resolve();
    await Promise.resolve();
  });
  return container;
}

describe("RequestStatsSection", () => {
  it("draws the day totals and the weekly ones", async () => {
    const container = await mount();
    const values = [...container.querySelectorAll(".sdr-stat b")].map(
      (node) => node.textContent
    );
    expect(values).toContain("7");
    expect(values).toContain("40");
    // Retries and 429s share one cell, as "retries · ratelimit".
    expect(values).toContain("2 · 3");
    expect(values).toContain("210 ms");
  });

  it("names the source and lists the operation table", async () => {
    const container = await mount();
    expect(container.textContent).toContain("JavStash");
    expect(container.textContent).toContain("queryScenes");
    expect(container.textContent).toContain("98.5");
    expect(container.textContent).toContain("task sync");
    // The page sizes line and the failure line.
    expect(container.textContent).toContain("100");
    expect(container.textContent).toContain("HTTP 500");
  });
});
