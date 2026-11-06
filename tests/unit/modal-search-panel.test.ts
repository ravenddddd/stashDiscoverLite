// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runLocalizedOp = vi.fn();
const runPluginOp = vi.fn();
vi.mock("@/api/plugin-op", () => ({
  runLocalizedOp: (...args: unknown[]) => runLocalizedOp(...args),
  runPluginOp: (...args: unknown[]) => runPluginOp(...args),
  pluginErrorMessage: (error: unknown) =>
    String((error as { message?: string })?.message ?? error),
}));

import { resetJackettIndexers } from "@/api/jackett";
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
  const Spinner = (props: { children?: unknown }) =>
    ReactLocal.createElement(
      "div",
      { className: "spinner-border" },
      props.children
    );
  const DropdownBase = (props: { children?: unknown; className?: string }) =>
    ReactLocal.createElement(
      "div",
      { className: ["dropdown", props.className].filter(Boolean).join(" ") },
      props.children
    );
  const DropdownToggle = (props: {
    children?: unknown;
    "data-sdr-search-kind"?: string;
  }) =>
    ReactLocal.createElement(
      "button",
      {
        type: "button",
        className: "btn",
        "data-sdr-search-kind": props["data-sdr-search-kind"],
      },
      props.children
    );
  const DropdownMenu = (props: { children?: unknown }) =>
    ReactLocal.createElement(
      "div",
      { className: "dropdown-menu" },
      props.children
    );
  const DropdownItem = (props: { children?: unknown; onClick?: () => void }) =>
    ReactLocal.createElement(
      "button",
      { type: "button", className: "dropdown-item", onClick: props.onClick },
      props.children
    );
  // The native shim reads `Bootstrap.Dropdown.Toggle` and friends as
  // properties of the component.
  const Dropdown = Object.assign(DropdownBase, {
    Toggle: DropdownToggle,
    Menu: DropdownMenu,
    Item: DropdownItem,
  });
  return { Button, ButtonGroup, Spinner, Dropdown };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetJackettIndexers();
  runPluginOp.mockResolvedValue({ indexers: [] });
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
      cat: "",
      indexers: [],
    });
    const input = document.querySelector(
      "[data-sdr-search-input]"
    ) as HTMLInputElement;
    expect(input.value).toBe("SSIS-001");
    expect(document.querySelector("[data-sdr-search-kind]")?.textContent).toBe(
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

  it("marks an edited query as custom", async () => {
    runLocalizedOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001", title: "A title" });

    const input = document.querySelector(
      "[data-sdr-search-input]"
    ) as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "edited query");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(document.querySelector("[data-sdr-search-kind]")?.textContent).toBe(
      "Custom"
    );
  });

  it("lists the preset queries in a selector", async () => {
    runLocalizedOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001", title: "A title" });

    const items = [...document.querySelectorAll(".dropdown-item")].map(
      (node) => node.textContent
    );
    expect(items[0]).toContain("SSIS-001");
    expect(items[1]).toContain("A title");

    act(() => {
      (document.querySelectorAll(".dropdown-item")[1] as HTMLElement).click();
    });
    expect(
      (document.querySelector("[data-sdr-search-input]") as HTMLInputElement)
        .value
    ).toBe("A title");
    expect(runLocalizedOp).toHaveBeenLastCalledWith({
      mode: "search",
      query: "A title",
      cat: "",
      indexers: [],
    });
  });

  it("sends the selected category and site", async () => {
    runLocalizedOp.mockResolvedValue({
      results: [{ title: "x", indexer: "nyaa", indexer_id: "nyaasi" }],
      count: 1,
    });
    await startSearch({}, { code: "SSIS-001" });

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    const checks = document.querySelectorAll(
      ".sdr-search-advanced .form-check-input"
    );
    act(() => {
      (checks[0] as HTMLInputElement).click(); // Movies
    });
    const site = [...document.querySelectorAll(".sdr-search-advanced label")]
      .find((label) => label.textContent === "nyaa")
      ?.querySelector("input") as HTMLInputElement;
    act(() => {
      site.click();
    });
    act(() => {
      (
        document.querySelector(".sdr-search-bar .btn-primary") as HTMLElement
      ).click();
    });

    expect(runLocalizedOp).toHaveBeenLastCalledWith({
      mode: "search",
      query: "SSIS-001",
      cat: "2000",
      indexers: ["nyaasi"],
    });
  });

  it("lists Jackett's configured sites", async () => {
    runPluginOp.mockResolvedValue({
      indexers: [{ id: "nyaasi", name: "Nyaa" }],
    });
    runLocalizedOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001" });

    await act(async () => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });

    expect(runPluginOp).toHaveBeenCalledWith({ mode: "indexers" });
    const labels = [
      ...document.querySelectorAll(".sdr-search-advanced label"),
    ].map((label) => label.textContent);
    expect(labels).toContain("Nyaa");
  });

  it("filters the site list from the menu's search box", async () => {
    runPluginOp.mockResolvedValue({
      indexers: [
        { id: "nyaasi", name: "Nyaa" },
        { id: "mteam", name: "M-Team" },
      ],
    });
    runLocalizedOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001" });

    await act(async () => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });

    const filter = document.querySelector(
      ".sdr-adv-menu-search input"
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    act(() => {
      setter?.call(filter, "m-te");
      filter.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(
      [...document.querySelectorAll(".sdr-adv-menu-list label")].map(
        (label) => label.textContent
      )
    ).toEqual(["All", "M-Team"]);
  });

  it("leaves the list empty when nothing was found", async () => {
    runLocalizedOp.mockResolvedValue({ results: [], count: 0 });

    await startSearch({}, { code: "SSIS-001", title: "A different title" });

    expect(document.querySelector(".sdr-search-header")?.textContent).toContain(
      "Search Results (0)"
    );
    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(0);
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

    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(10);
    const buttons = document.querySelectorAll(".sdr-search-pager button");
    const next = buttons[buttons.length - 1] as HTMLButtonElement;
    await act(async () => {
      next.click();
    });
    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(5);
  });
});
