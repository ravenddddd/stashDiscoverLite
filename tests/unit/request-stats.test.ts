// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import {
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { RequestStatsSection } from "@/features/settings/cache/request-stats";

const clearDatabase = vi.hoisted(() => vi.fn());
vi.mock("@/api/maintenance", () => ({ clearDatabase }));

vi.mock("@/api/stats", () => {
  const day = {
    requests: 7,
    errors: 1,
    retries: 2,
    ratelimit: 3,
    bytes: 2048,
    returned: 120,
    avg_duration_ms: 210.4,
  };
  const week = {
    requests: 40,
    errors: 2,
    retries: 5,
    ratelimit: 6,
    bytes: 8192,
    returned: 900,
    avg_duration_ms: 190,
  };
  const opDay = {
    op: "queryScenes",
    requests: 6,
    errors: 0,
    avg_duration_ms: 200,
    avg_per_page: 100,
    avg_returned: 98.5,
    returned: 591,
    total: 1234,
  };
  const callerDay = {
    caller: "task sync",
    requests: 5,
    errors: 0,
    returned: 500,
    bytes: 4096,
  };
  const stats = {
    summary: {
      day,
      week,
      busiest_minute: 4,
      busiest_day: 9,
      retention_ms: 604800000,
    },
    by_endpoint: [
      {
        endpoint: "https://javstash.org/graphql",
        day,
        week,
      },
    ],
    by_op: {
      day: [opDay],
      week: [{ ...opDay, requests: 20 }],
    },
    by_caller: {
      day: [callerDay],
      week: [{ ...callerDay, requests: 26 }],
    },
    hourly: [
      { bucket: Math.floor(Date.now() / 3600000) * 3600000, requests: 3 },
    ],
    daily: [
      { bucket: Math.floor(Date.now() / 86400000) * 86400000, requests: 5 },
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

function values(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".sdl-metric-value")].map(
    (node) => node.textContent ?? ""
  );
}

/** The two window buttons, in the order the component draws them. */
function windowButtons(container: HTMLElement): HTMLButtonElement[] {
  return [
    ...container.querySelectorAll(".sdl-segmented button"),
  ] as HTMLButtonElement[];
}

describe("RequestStatsSection", () => {
  it("draws the 24-hour numbers by default", async () => {
    const container = await mount();
    const shown = values(container);
    expect(shown).toContain("7");
    expect(shown).toContain("2");
    expect(shown).toContain("3");
    expect(shown).toContain("210 ms");
    expect(shown).toContain("4 / min");
    expect(container.querySelectorAll(".sdl-bar")).toHaveLength(24);
  });

  it("switches every number and the bars to the week", async () => {
    const container = await mount();
    const week = windowButtons(container)[1];
    expect(week?.textContent).toBe("7 days");
    await act(async () => {
      week?.click();
    });
    const shown = values(container);
    expect(shown).toContain("40");
    expect(shown).toContain("190 ms");
    expect(shown).toContain("9 / day");
    expect(container.querySelectorAll(".sdl-bar")).toHaveLength(7);
  });

  it("expands all three tables from one control", async () => {
    const container = await mount();
    expect(container.querySelector(".sdl-collapsible")).toBeNull();
    const row = container.querySelector(".sdl-stats-details") as HTMLElement;
    await act(async () => {
      row.click();
    });
    const tables = container.querySelectorAll(".sdl-stats-table");
    expect(tables).toHaveLength(3);
    // Translated labels, with the raw identifier in the title.
    expect(container.textContent).toContain("Scenes page");
    expect(container.textContent).toContain("Background sync");
    expect(container.querySelector('[title="queryScenes"]')?.textContent).toBe(
      "Scenes page"
    );
    expect(container.querySelector('[title="task sync"]')?.textContent).toBe(
      "Background sync"
    );
  });

  it("clears the request log from this card, after a confirming click", async () => {
    clearDatabase.mockResolvedValue({ what: "requests", removed: 111 });
    const container = await mount();
    const find = (label: string): HTMLButtonElement | undefined =>
      [...container.querySelectorAll("button")].find(
        (node) => (node.textContent || "").trim() === label
      ) as HTMLButtonElement | undefined;

    fireEvent.click(find("Clear") as HTMLButtonElement);
    expect(clearDatabase).not.toHaveBeenCalled();
    fireEvent.click(find("Confirm") as HTMLButtonElement);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(clearDatabase).toHaveBeenCalledWith({ what: "requests" });
  });
});
