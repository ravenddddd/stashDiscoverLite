// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runLocalizedOp = vi.fn();
vi.mock("@/api/plugin-op", () => ({
  runLocalizedOp: (...args: unknown[]) => runLocalizedOp(...args),
  pluginErrorMessage: (error: unknown) =>
    String((error as { message?: string })?.message ?? error),
}));

import type { QueryScene } from "@/features/modal/search-query";
import { SearchPanel } from "@/features/modal/ui/search-panel";
import {
  openModalSearch,
  requestModalSearch,
} from "@/features/modal/search-state";

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
// @ts-expect-error -- untyped on purpose
import { createRoot } from "react-dom/client";
// @ts-expect-error -- untyped on purpose
import { act } from "react-dom/test-utils";

type Root = { render(node: unknown): void; unmount(): void };
let container: HTMLElement;
let root: Root;

function mount(): void {
  act(() => {
    root.render(React.createElement(SearchPanel, null));
  });
}

async function startSearch(item: unknown, scene: QueryScene): Promise<void> {
  await act(async () => {
    openModalSearch(item, scene);
    requestModalSearch();
  });
}

/** The parts of Bootstrap the native pagination uses. */
function bootstrapStub(): Record<string, unknown> {
  const ReactLocal = React as unknown as {
    createElement(
      type: string,
      props: unknown,
      ...children: unknown[]
    ): unknown;
  };
  const Button = (props: {
    children?: unknown;
    onClick?: () => void;
    disabled?: boolean;
  }) =>
    ReactLocal.createElement(
      "button",
      {
        type: "button",
        className: "btn",
        onClick: props.onClick,
        disabled: props.disabled,
      },
      props.children
    );
  const ButtonGroup = (props: { children?: unknown }) =>
    ReactLocal.createElement("div", { className: "btn-group" }, props.children);
  return { Button, ButtonGroup };
}

beforeEach(() => {
  vi.clearAllMocks();
  (
    window as unknown as { PluginApi: { libraries?: unknown } }
  ).PluginApi.libraries = { Bootstrap: bootstrapStub() };
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  document.body.innerHTML = "";
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  mount();
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
});

describe("the search panel", () => {
  it("shows nothing before the first request", () => {
    expect(document.querySelector(".sdr-search-bar")).toBeNull();
    expect(document.querySelector(".sdr-search-header")).toBeNull();
  });

  it("builds the query from the scene and renders the results", async () => {
    runLocalizedOp.mockResolvedValue({
      results: [
        {
          title: "SSIS-001 the real one",
          seeders: 3,
          leechers: 1,
          download_volume: 0,
        },
        { title: "SSIS-001 extra", download_volume: 0.5 },
      ],
      count: 2,
      query: "SSIS-001",
    });

    await startSearch({}, { code: "SSIS-001", title: "A title" });

    expect(runLocalizedOp).toHaveBeenCalledWith({
      mode: "search",
      query: "SSIS-001",
    });
    const input = document.querySelector(
      "[data-sdr-search-input]"
    ) as HTMLInputElement;
    expect(input.value).toBe("SSIS-001");
    expect(document.querySelector("[data-sdr-search-src]")?.textContent).toBe(
      "code"
    );
    expect(document.querySelector(".sdr-search-header")?.textContent).toContain(
      "Search Results (2)"
    );
    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(2);
    expect(
      document.querySelector(".sdr-search-item-seeders")?.textContent
    ).toBe("3");
    const badges = [...document.querySelectorAll(".sdr-search-badge")].map(
      (node) => node.textContent
    );
    expect(badges).toEqual(["-100%", "-50%"]);
  });

  it("offers another query when nothing was found", async () => {
    runLocalizedOp.mockResolvedValue({ results: [], count: 0 });

    await startSearch({}, { code: "SSIS-001", title: "A different title" });

    expect(document.querySelector(".sdr-search-empty")?.textContent).toBe(
      "No resources found"
    );
    const alt = document.querySelector(
      ".sdr-search-alts button"
    ) as HTMLButtonElement;
    expect(alt.textContent).toBe("title");

    runLocalizedOp.mockResolvedValue({
      results: [{ title: "A different title" }],
      count: 1,
    });
    await act(async () => {
      alt.click();
    });
    expect(runLocalizedOp).toHaveBeenLastCalledWith({
      mode: "search",
      query: "A different title",
    });
    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(1);
  });

  it("reports a failure instead of leaving the button spinning", async () => {
    runLocalizedOp.mockRejectedValue(new Error("backend down"));

    await startSearch({}, { code: "SSIS-001" });

    expect(document.querySelector(".sdr-search-error")?.textContent).toBe(
      "Search failed: backend down"
    );
  });

  it("pages a long list", async () => {
    const results = Array.from({ length: 25 }, (_, index) => ({
      title: `SSIS-001 result ${index}`,
    }));
    runLocalizedOp.mockResolvedValue({ results, count: 25 });

    await startSearch({}, { code: "SSIS-001" });

    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(20);
    const buttons = document.querySelectorAll(".sdr-search-pager button");
    const next = buttons[buttons.length - 1] as HTMLButtonElement;
    await act(async () => {
      next.click();
    });
    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(5);
  });
});
