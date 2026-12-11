// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { RequestStatsSection } from "@/features/settings/cache/request-stats";

vi.mock("@/api/stats", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const HOUR = 60 * 60 * 1000;
  function payload(from: number, to: number) {
    const week = to - from >= 6 * DAY;
    const summary = week
      ? {
          requests: 40,
          errors: 2,
          retries: 5,
          ratelimit: 6,
          bytes: 8192,
          returned: 900,
          avg_duration_ms: 190,
          busiest: 9,
        }
      : {
          requests: 7,
          errors: 1,
          retries: 2,
          ratelimit: 3,
          bytes: 2048,
          returned: 120,
          avg_duration_ms: 210.4,
          busiest: 4,
        };
    const size = week ? DAY : HOUR;
    const buckets = Array.from({ length: week ? 7 : 24 }, (_, index) => ({
      at: from + index * size,
      requests: index === 0 ? summary.busiest : 0,
    }));
    return {
      from,
      to,
      bucket: week ? "day" : "hour",
      summary,
      buckets,
      by_endpoint: [
        {
          endpoint: "https://javstash.org/graphql",
          requests: week ? 30 : 6,
          errors: 0,
          bytes: 4096,
          returned: 591,
          avg_duration_ms: 200,
        },
      ],
      by_op: [
        {
          op: "queryScenes",
          requests: week ? 20 : 6,
          errors: 0,
          avg_duration_ms: 200,
          avg_per_page: 100,
          avg_returned: 98.5,
          returned: 591,
          total: 1234,
        },
        {
          op: "version",
          requests: 2,
          errors: 0,
          avg_duration_ms: 50,
          avg_per_page: null,
          avg_returned: null,
          returned: 0,
          total: 0,
        },
      ],
      by_caller: [
        {
          caller: "task sync",
          requests: week ? 26 : 5,
          errors: 0,
          returned: 500,
          bytes: 4096,
        },
        {
          caller: "sources.list",
          requests: 1,
          errors: 0,
          returned: 0,
          bytes: 0,
        },
        {
          caller: "downloads.refresh",
          requests: 1,
          errors: 0,
          returned: 0,
          bytes: 0,
        },
        {
          caller: "entity.import",
          requests: 1,
          errors: 0,
          returned: 0,
          bytes: 0,
        },
      ],
    };
  }
  return {
    readRequestStats: ({ from, to }: { from: number; to: number }) =>
      Promise.resolve(payload(from, to)),
  };
});

vi.mock("@/data/source-rows", () => ({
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

/** The two preset buttons, in the order the component draws them. */
function windowButtons(container: HTMLElement): HTMLButtonElement[] {
  return [
    ...container.querySelectorAll(
      ".sdl-segmented button:not(.sdl-stats-calendar)"
    ),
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
    expect(shown).toContain("4 / hour");
    expect(container.querySelectorAll(".sdl-bar")).toHaveLength(24);
    // Each bar says which bucket it is and how many requests it holds.
    const title =
      container.querySelector(".sdl-bar")?.getAttribute("title") ?? "";
    expect(title).toContain("Time:");
    expect(title).toContain("\nRequests:");
  });

  it("switches every number and the bars to the week", async () => {
    const container = await mount();
    const week = windowButtons(container)[1];
    expect(week?.textContent).toBe("Last 7 days");
    await act(async () => {
      week?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    const shown = values(container);
    expect(shown).toContain("40");
    expect(shown).toContain("190 ms");
    expect(shown).toContain("9 / day");
    expect(container.querySelectorAll(".sdl-bar")).toHaveLength(7);
  });

  it("opens the calendar straight from its icon", async () => {
    const container = await mount();
    const calendar = container.querySelector(
      ".sdl-stats-calendar"
    ) as HTMLButtonElement;
    expect(calendar).not.toBeNull();
    // The icon is the picker's own input: no extra row and no Apply step.
    expect(container.querySelector(".sdl-stats-range")).toBeNull();
    await act(async () => {
      calendar.click();
      await Promise.resolve();
    });
    expect(container.querySelector(".react-datepicker")).not.toBeNull();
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
    expect(container.querySelector('[title="version"]')?.textContent).toBe(
      "Version check"
    );
    expect(container.querySelector('[title="sources.list"]')?.textContent).toBe(
      "Source list"
    );
    expect(
      container.querySelector('[title="downloads.refresh"]')?.textContent
    ).toBe("Download steps");
    expect(
      container.querySelector('[title="entity.import"]')?.textContent
    ).toBe("Entity import");
  });

  it("names its target and toggles from the caret", async () => {
    const container = await mount();
    const caret = container.querySelector(
      ".sdl-stats-caret"
    ) as HTMLButtonElement;
    expect(caret.getAttribute("aria-expanded")).toBe("false");
    expect(caret.getAttribute("aria-controls")).toBe("sdl-stats-details");

    await act(async () => {
      caret.click();
    });
    expect(caret.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector("#sdl-stats-details")).not.toBeNull();

    await act(async () => {
      caret.click();
    });
    // The caret stops the row's click, so this is one toggle, not two.
    expect(caret.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("#sdl-stats-details")).toBeNull();
  });

  it("has no clear row: the log is kept", async () => {
    const container = await mount();
    expect(
      [...container.querySelectorAll("button")].some(
        (node) => (node.textContent || "").trim() === "Clear"
      )
    ).toBe(false);
  });
});
