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

import { resetJackettCaps } from "@/api/caps";
import { resetJackettIndexers } from "@/api/jackett";
import type { QueryScene } from "@/features/modal/search-query";
import { SearchPanel } from "@/features/modal/ui/search-panel";
import {
  openModalSearch,
  requestModalSearch,
  resetModalSearch,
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

/** Group 0 is categories, group 1 is sites. */
function optionGroup(index: number): HTMLElement | null {
  return (
    document.querySelectorAll<HTMLElement>(
      ".sdr-search-advanced .sdr-adv-group"
    )[index] ?? null
  );
}

function optionLabels(index: number): string[] {
  const node = optionGroup(index);
  return [...(node?.querySelectorAll("label") ?? [])].map(
    (label) => label.textContent ?? ""
  );
}

function clickOption(index: number, text: string): void {
  const label = [...(optionGroup(index)?.querySelectorAll("label") ?? [])].find(
    (item) => item.textContent === text
  );
  const input = label?.querySelector("input") as HTMLInputElement | null;
  if (!input) throw new Error(`No option "${text}" in group ${index}`);
  act(() => input.click());
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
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
  resetJackettCaps();
  resetModalSearch();
  sessionStorage.clear();
  localStorage.clear();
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

  it("badges every download-volume state", async () => {
    runLocalizedOp.mockResolvedValue({
      results: [
        { title: "free", download_volume: 0 },
        { title: "half", download_volume: 0.5 },
        { title: "full", download_volume: 1 },
        { title: "unknown" },
      ],
      count: 4,
    });
    await startSearch({}, { code: "SSIS-001" });

    const badges = [...document.querySelectorAll(".sdr-search-badge")];
    expect(badges.map((badge) => badge.textContent)).toEqual([
      "-100%",
      "-50%",
      "100%",
      "???",
    ]);
    const freeStyle = badges[0]?.getAttribute("style") ?? "";
    const fullStyle = badges[2]?.getAttribute("style") ?? "";
    expect(freeStyle).toContain("background-color");
    expect(fullStyle).toContain("background-color");
    expect(freeStyle).not.toBe(fullStyle);
    expect(badges[3]?.className).toContain("sdr-search-badge-unknown");
    expect(badges[3]?.getAttribute("style")).toBeNull();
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
    runPluginOp.mockImplementation((args: { mode?: string }) =>
      Promise.resolve(
        args?.mode === "caps"
          ? { caps: { nyaasi: [{ id: "2000", name: "Movies" }] } }
          : { indexers: [{ id: "nyaasi", name: "nyaa" }] }
      )
    );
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
    clickOption(0, "2000 (Movies)");
    clickOption(1, "nyaa");
    await settle();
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

  it("offers the standard categories until a site is chosen", async () => {
    runLocalizedOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001" });

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });

    expect(optionLabels(0)).toContain("2000 (Movies)");
    expect(optionLabels(0)).toContain("6060 (XXX/ImageSet)");
    expect(runPluginOp).not.toHaveBeenCalledWith(
      expect.objectContaining({ mode: "caps" })
    );
  });

  it("shows only freeleech rows when the free button is on", async () => {
    runLocalizedOp.mockResolvedValue({
      results: [
        { title: "free", download_volume: 0 },
        { title: "paid", download_volume: 1 },
      ],
      count: 2,
    });
    await startSearch({}, { code: "SSIS-001" });
    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(2);

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    const button = document.querySelector(
      "[data-sdr-only-free]"
    ) as HTMLButtonElement;
    act(() => button.click());

    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(1);
    expect(document.querySelector(".sdr-search-item-title")?.textContent).toBe(
      "free"
    );
    expect(document.querySelector(".sdr-search-header")?.textContent).toBe(
      "Search Results (1 / 2)"
    );
  });

  it("hides a result column but keeps the title", async () => {
    runLocalizedOp.mockResolvedValue({
      results: [
        { title: "x", size: 10, size_human: "10 GB", seeders: 3, leechers: 1 },
      ],
      count: 1,
    });
    await startSearch({}, { code: "SSIS-001" });
    expect(document.querySelectorAll(".sdr-search-item-size")).toHaveLength(1);

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    // The site picker is absent in this case (no sites configured), so find
    // the column group by its label instead of by menu position.
    const columns = [
      ...document.querySelectorAll<HTMLElement>(
        ".sdr-search-advanced .sdr-adv-group"
      ),
    ]
      .find(
        (group) =>
          group.querySelector(".sdr-adv-title")?.textContent === "Columns"
      )
      ?.querySelector<HTMLElement>(".sdr-adv-select");
    const labelFor = (text: string) =>
      [...(columns?.querySelectorAll("label") ?? [])].find(
        (label) => label.textContent === text
      );
    expect(labelFor("Title")?.querySelector("input")?.disabled).toBe(true);

    act(() => {
      (labelFor("Size")?.querySelector("input") as HTMLInputElement).click();
    });

    expect(document.querySelectorAll(".sdr-search-item-size")).toHaveLength(0);
    expect(document.querySelectorAll(".sdr-search-item-title")).toHaveLength(1);
  });

  it("hides dead torrents when the seeded button is on", async () => {
    runLocalizedOp.mockResolvedValue({
      results: [
        { title: "dead", seeders: 0 },
        { title: "alive", seeders: 4 },
        { title: "unknown" },
      ],
      count: 3,
    });
    await startSearch({}, { code: "SSIS-001" });
    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(3);

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    const button = document.querySelector(
      "[data-sdr-only-alive]"
    ) as HTMLButtonElement;
    act(() => button.click());

    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelectorAll(".sdr-search-item")).toHaveLength(2);
    const titles = [...document.querySelectorAll(".sdr-search-item-title")].map(
      (cell) => cell.textContent
    );
    expect(titles).toEqual(["alive", "unknown"]);
    expect(document.querySelector(".sdr-search-header")?.textContent).toBe(
      "Search Results (2 / 3)"
    );
  });

  it("quick-selects only the XXX categories", async () => {
    runLocalizedOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001" });

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    const quick = document.querySelector(
      "[data-sdr-quick-xxx]"
    ) as HTMLButtonElement;
    expect(quick.disabled).toBe(false);

    act(() => quick.click());
    // The picker itself is narrowed to the 60xx ids.
    expect(
      optionLabels(0)
        .slice(1)
        .every((label) => label.startsWith("60"))
    ).toBe(true);
    act(() => {
      (
        document.querySelector(".sdr-search-bar .btn-primary") as HTMLElement
      ).click();
    });
    expect(runLocalizedOp).toHaveBeenLastCalledWith({
      mode: "search",
      query: "SSIS-001",
      cat: "6000,6010,6020,6030,6040,6045,6050,6060,6070,6080,6090",
      indexers: [],
    });

    // Pressing it again returns to every category.
    act(() => quick.click());
    expect(optionLabels(0)).toContain("2000 (Movies)");
    act(() => {
      (
        document.querySelector(".sdr-search-bar .btn-primary") as HTMLElement
      ).click();
    });
    expect(runLocalizedOp).toHaveBeenLastCalledWith({
      mode: "search",
      query: "SSIS-001",
      cat: "",
      indexers: [],
    });
  });

  it("offers the union of the chosen sites' categories", async () => {
    const caps: Record<string, Array<{ id: string; name: string }>> = {
      a: [
        { id: "2000", name: "Movies" },
        { id: "5000", name: "TV" },
      ],
      b: [
        { id: "5000", name: "TV" },
        { id: "6000", name: "XXX" },
      ],
    };
    runPluginOp.mockImplementation(
      (args: { mode?: string; indexers?: string[] }) =>
        Promise.resolve(
          args?.mode === "caps"
            ? {
                caps: Object.fromEntries(
                  (args.indexers ?? []).map((id) => [id, caps[id] ?? []])
                ),
              }
            : {
                indexers: [
                  { id: "a", name: "Site A" },
                  { id: "b", name: "Site B" },
                ],
              }
        )
    );
    runLocalizedOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001" });

    await act(async () => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    await settle();

    clickOption(1, "Site A");
    await settle();
    expect(optionLabels(0)).toEqual(["All", "2000 (Movies)", "5000 (TV)"]);

    clickOption(1, "Site B");
    await settle();
    expect(optionLabels(0)).toEqual([
      "All",
      "2000 (Movies)",
      "5000 (TV)",
      "6000 (XXX)",
    ]);
  });

  it("loads the advanced options as soon as the bar appears", async () => {
    runPluginOp.mockResolvedValue({
      indexers: [{ id: "nyaasi", name: "Nyaa" }],
    });
    runLocalizedOp.mockResolvedValue({ results: [], count: 0 });

    await startSearch({}, { code: "SSIS-001" });
    await settle();

    expect(runPluginOp).toHaveBeenCalledWith({ mode: "indexers" });
    // Still closed: the prefetch is what the first open will reuse.
    expect(document.querySelector(".sdr-search-advanced")).toBeNull();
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

    const filter = optionGroup(1)?.querySelector(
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

    expect(optionLabels(1)).toEqual(["All", "M-Team"]);
  });

  it("cycles a header through sort, reverse and default", async () => {
    runLocalizedOp.mockResolvedValue({
      results: [
        { title: "one", size: 10 },
        { title: "two", size: 30 },
        { title: "three", size: 20 },
      ],
      count: 3,
    });
    await startSearch({}, { code: "SSIS-001" });

    const titles = () =>
      [...document.querySelectorAll(".sdr-search-item-title")].map(
        (cell) => cell.textContent
      );
    const sizeHeader = [...document.querySelectorAll(".sdr-sort-btn")].find(
      (button) => button.textContent?.startsWith("Size")
    ) as HTMLElement;

    expect(titles()).toEqual(["one", "two", "three"]);

    act(() => sizeHeader.click());
    expect(titles()).toEqual(["two", "three", "one"]);

    act(() => sizeHeader.click());
    expect(titles()).toEqual(["one", "three", "two"]);

    act(() => sizeHeader.click());
    expect(titles()).toEqual(["one", "two", "three"]);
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
