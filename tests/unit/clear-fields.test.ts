// @vitest-environment jsdom
/**
 * The clear-fields dialog: the counts it shows, and the arguments it queues
 * the task with. The task itself is the backend's; this file is about the two
 * questions the dialog asks.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { setLocale, setNativeFormatter } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";

const api = vi.hoisted(() => ({
  counts: { performers: 3, studios: 2, tags: 1 },
  runTask: vi.fn((..._args: unknown[]) => Promise.resolve("job-1")),
}));

vi.mock("@/api/stash", () => ({
  callGQL: () =>
    Promise.resolve({
      performers: { count: api.counts.performers },
      studios: { count: api.counts.studios },
      tags: { count: api.counts.tags },
    }),
}));

vi.mock("@/api/catalog", () => ({
  runPluginTask: (...args: unknown[]) => api.runTask(...args),
}));

import { ClearFieldsSetting } from "@/features/settings/database/clear-fields";

async function open(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = render(React.createElement(ClearFieldsSetting)).container;
    for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
  });
  const button = container.querySelector(
    ".sdl-clear-fields-open"
  ) as HTMLElement | null;
  expect(button).not.toBeNull();
  await act(async () => {
    button?.click();
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
  });
  return container;
}

beforeEach(() => {
  setLocale("");
  // Stash supplies the record-kind words, as it does for the counts elsewhere.
  setNativeFormatter((descriptor) => {
    const labels: Record<string, string> = {
      performers: "Performers",
      studios: "Studios",
      tags: "Tags",
      "config.tasks.only_dry_run":
        "Only perform a dry run. Don't remove anything",
    };
    return labels[descriptor.id] ?? descriptor.id;
  });
  api.runTask.mockClear();
  installReactDom();
});

afterEach(() => {
  setNativeFormatter(null);
  cleanup();
});

describe("the clear-fields dialog", () => {
  it("shows what a run would touch, one row per kind", async () => {
    const container = await open();
    const headings = [...container.querySelectorAll("h3")].map((node) =>
      node.textContent?.trim()
    );
    expect(headings).toContain("Performers (3)");
    expect(headings).toContain("Studios (2)");
    expect(headings).toContain("Tags (1)");
    // Only the rehearsal is a control: there is nothing to choose per kind.
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(
      1
    );
    // One button, whether the run is a rehearsal or a real clear.
    expect(container.textContent).toContain(
      "Only perform a dry run. Don't remove anything"
    );
    expect(
      [...container.querySelectorAll("button")].some(
        (button) => button.textContent === "Start"
      )
    ).toBe(true);
  });

  it("queues a real clear with dryRun=false", async () => {
    const container = await open();
    const dry = container.querySelector(
      "#sdl-clear-fields-dry-run"
    ) as HTMLInputElement;
    expect(dry.checked).toBe(true);

    await act(async () => {
      dry.click();
      await Promise.resolve();
    });
    const confirm = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Start"
    ) as HTMLButtonElement;
    expect(confirm).toBeDefined();
    await act(async () => {
      confirm.click();
      for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
    });

    expect(api.runTask).toHaveBeenCalledWith("ClearFields", {
      dryRun: "false",
    });
    // Queued is the answer: the dialog closes and the job list takes over.
    expect(container.querySelector(".sdl-clear-fields-modal")).toBeNull();
  });

  it("keeps the dialog open and says why when queueing fails", async () => {
    api.runTask.mockImplementationOnce(() =>
      Promise.reject(new Error("no plugin process"))
    );
    const container = await open();
    const confirm = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Start"
    ) as HTMLButtonElement;
    await act(async () => {
      confirm.click();
      for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
    });
    expect(container.textContent).toContain("Field cleanup failed: ");
    expect(container.querySelector(".sdl-clear-fields-modal")).not.toBeNull();
  });
});
