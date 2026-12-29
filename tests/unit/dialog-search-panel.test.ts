// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runPluginOp, storeOp, pluginErrorCode, toast } = vi.hoisted(() => ({
  runPluginOp: vi.fn(),
  storeOp: (op: string, payload?: Record<string, unknown>) =>
    runPluginOp(
      payload === undefined
        ? { mode: "store", op }
        : { mode: "store", op, payload }
    ),
  pluginErrorCode: vi.fn(() => null as string | null),
  toast: vi.fn(),
}));
vi.mock("@/ui/toast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ui/toast")>()),
  toast,
}));
vi.mock("@/api/plugin-op", () => ({
  runPluginOp: (...args: unknown[]) => runPluginOp(...args),
  storeOp,
  pluginErrorCode: () => pluginErrorCode(),
  pluginErrorMessage: (error: unknown) =>
    String((error as { message?: string })?.message ?? error),
}));

import { resetIndexerCaps } from "@/api/caps";
import { resetIndexerSites } from "@/api/indexers";
import type { QueryScene } from "@/features/dialog/search/query";
import { SearchPanel } from "@/features/dialog/search/panel";
import {
  getDialogSearchState,
  openDialogSearch,
  requestDialogSearch,
  resetDialogSearch,
} from "@/features/dialog/search/state";
import { t } from "@/lib/i18n";

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";

function mount(): void {
  render(React.createElement(SearchPanel, null));
}

async function startSearch(item: unknown, scene: QueryScene): Promise<void> {
  await act(async () => {
    openDialogSearch(item, scene);
    requestDialogSearch();
  });
}

/** Group 0 is categories, group 1 is sites. */
function optionGroup(index: number): HTMLElement | null {
  return (
    document.querySelectorAll<HTMLElement>(
      ".sdl-search-advanced .sdl-adv-group"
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
  const option = [
    ...(optionGroup(index)?.querySelectorAll<HTMLElement>(".sdl-adv-option") ??
      []),
  ].find((item) => item.querySelector("label")?.textContent === text);
  const input = option?.querySelector("input") as HTMLInputElement | null;
  if (!input) throw new Error(`No option "${text}" in group ${index}`);
  act(() => input.click());
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
}

/**
 * The panel asks for indexers, caps and the search itself through the same op,
 * so a mock that returns one shape for everything cannot model it. Dispatch on
 * the mode; anything unlisted answers an empty result set.
 */
function mockOps(
  handlers: Record<string, (args: { indexers?: string[] }) => unknown>
): void {
  runPluginOp.mockImplementation(
    (args: { mode?: string; indexers?: string[] }) =>
      Promise.resolve(
        handlers[args?.mode ?? "search"]?.(args) ?? { results: [], count: 0 }
      )
  );
}

/** The parts of Bootstrap the search panel and the native pagination use. */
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
    variant?: string;
    size?: string;
    className?: string;
    [key: string]: unknown;
  }) =>
    ReactLocal.createElement(
      "button",
      {
        ...props,
        type: "button",
        className: [
          "btn",
          `btn-${props.variant ?? "primary"}`,
          props.size ? `btn-${props.size}` : "",
          props.className,
        ]
          .filter(Boolean)
          .join(" "),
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
  const Badge = (props: {
    children?: unknown;
    variant?: string;
    className?: string;
    style?: unknown;
  }) =>
    ReactLocal.createElement(
      "span",
      {
        className: [
          "badge",
          props.variant && `badge-${props.variant}`,
          props.className,
        ]
          .filter(Boolean)
          .join(" "),
        style: props.style,
      },
      props.children
    );
  const Alert = (props: {
    children?: unknown;
    variant?: string;
    className?: string;
  }) =>
    ReactLocal.createElement(
      "div",
      {
        className: [
          "alert",
          `alert-${props.variant ?? "primary"}`,
          props.className,
        ]
          .filter(Boolean)
          .join(" "),
      },
      props.children
    );
  const Table = (props: { children?: unknown; className?: string }) =>
    ReactLocal.createElement(
      "table",
      { className: ["table", props.className].filter(Boolean).join(" ") },
      props.children
    );
  const FormControl = (props: Record<string, unknown>) =>
    ReactLocal.createElement("input", {
      ...props,
      type: (props.type as string) ?? "text",
      className: "form-control",
    });
  // react-bootstrap's Form.Check: the input and its label are siblings inside
  // a `.form-check`; the label is tied to the input through `htmlFor`.
  const FormCheck = (props: {
    id?: string;
    checked?: boolean;
    disabled?: boolean;
    onChange?: () => void;
    className?: string;
    label?: unknown;
  }) =>
    ReactLocal.createElement(
      "div",
      { className: ["form-check", props.className].filter(Boolean).join(" ") },
      ReactLocal.createElement("input", {
        type: "checkbox",
        className: "form-check-input",
        id: props.id,
        checked: props.checked,
        disabled: props.disabled,
        onChange: props.onChange,
      }),
      props.label == null
        ? null
        : ReactLocal.createElement(
            "label",
            { className: "form-check-label", htmlFor: props.id },
            props.label
          )
    );
  const DropdownBase = (props: { children?: unknown; className?: string }) =>
    ReactLocal.createElement(
      "div",
      { className: ["dropdown", props.className].filter(Boolean).join(" ") },
      props.children
    );
  const DropdownToggle = (props: {
    children?: unknown;
    "data-sdl-search-kind"?: string;
  }) =>
    ReactLocal.createElement(
      "button",
      {
        type: "button",
        className: "btn",
        "data-sdl-search-kind": props["data-sdl-search-kind"],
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
  return {
    Alert,
    Badge,
    Button,
    ButtonGroup,
    Dropdown,
    Form: { Control: FormControl, Check: FormCheck },
    Spinner,
    Table,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetIndexerSites();
  resetIndexerCaps();
  resetDialogSearch();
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
  pluginErrorCode.mockReturnValue(null);
  mount();
});

afterEach(() => {
  cleanup();
});

describe("the search panel", () => {
  it("shows nothing before the first request", () => {
    expect(document.querySelector(".sdl-search-bar")).toBeNull();
    expect(document.querySelector(".sdl-search-header")).toBeNull();
  });

  it("builds the query from the scene and renders the results", async () => {
    runPluginOp.mockResolvedValue({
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

    expect(runPluginOp).toHaveBeenCalledWith({
      mode: "search",
      type: "jackett",
      // The default kind is the title; this scene has one.
      query: "A title",
      cat: "",
      indexers: [],
    });
    const input = document.querySelector(
      "[data-sdl-search-input]"
    ) as HTMLInputElement;
    expect(input.value).toBe("A title");
    // Stash's own word for the title; the test DOM has no native messages.
    expect(document.querySelector("[data-sdl-search-kind]")?.textContent).toBe(
      t("native.title")
    );
    expect(document.querySelector(".sdl-search-header")?.textContent).toContain(
      "Search Results (2)"
    );
    expect(document.querySelectorAll(".sdl-search-item")).toHaveLength(2);
    expect(
      document.querySelector(".sdl-search-item-seeders")?.textContent
    ).toBe("3");
    const badges = [...document.querySelectorAll(".sdl-search-badge")].map(
      (node) => node.textContent
    );
    expect(badges).toEqual(["-100%", "-50%"]);
  });

  it("badges every download-volume state", async () => {
    runPluginOp.mockResolvedValue({
      results: [
        { title: "free", download_volume: 0 },
        { title: "half", download_volume: 0.5 },
        { title: "full", download_volume: 1 },
        { title: "unknown" },
      ],
      count: 4,
    });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

    const badges = [...document.querySelectorAll(".sdl-search-badge")];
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
    expect(badges[3]?.className).toContain("sdl-search-badge-unknown");
    expect(badges[3]?.getAttribute("style")).toBeNull();
  });

  it("marks an edited query as custom", async () => {
    runPluginOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001", title: "A title" });

    const input = document.querySelector(
      "[data-sdl-search-input]"
    ) as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "edited query");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(document.querySelector("[data-sdl-search-kind]")?.textContent).toBe(
      t("native.custom")
    );
  });

  it("lists the preset queries in a selector", async () => {
    runPluginOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001", title: "A title" });

    const items = [...document.querySelectorAll(".dropdown-item")].map(
      (node) => node.textContent
    );
    // The three kinds are always listed, in display order; the date row is
    // disabled here because the scene has no release date.
    expect(items).toHaveLength(3);
    expect(items[0]).toContain("A title");
    expect(items[1]).toContain("SSIS-001");

    act(() => {
      (document.querySelectorAll(".dropdown-item")[0] as HTMLElement).click();
    });
    expect(
      (document.querySelector("[data-sdl-search-input]") as HTMLInputElement)
        .value
    ).toBe("A title");
    expect(runPluginOp).toHaveBeenLastCalledWith({
      mode: "search",
      type: "jackett",
      query: "A title",
      cat: "",
      indexers: [],
    });
  });

  it("does not submit an IME commit as a search", async () => {
    mockOps({});
    await startSearch({}, { code: "SSIS-001", title: "A title" });
    const input = document.querySelector(
      "[data-sdl-search-input]"
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    act(() => {
      setter?.call(input, "SSIS");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const searches = () =>
      runPluginOp.mock.calls
        .map(([args]) => args as { mode?: string; query?: string })
        .filter((args) => args.mode === "search");
    runPluginOp.mockClear();

    const composing = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
    });
    // jsdom's KeyboardEventInit drops isComposing; put it on the event.
    Object.defineProperty(composing, "isComposing", { value: true });
    act(() => {
      input.dispatchEvent(composing);
    });
    await settle();
    expect(searches()).toHaveLength(0);

    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    await settle();
    expect(searches()).toHaveLength(1);
    expect(searches()[0]?.query).toBe("SSIS");
  });

  it("starts the next search on the pinned kind", async () => {
    mockOps({ search: () => ({ results: [], count: 0 }) });
    await startSearch({}, { code: "SSIS-001", title: "A title" });

    // The default kind is the title, so the first search used it.
    let searches = runPluginOp.mock.calls
      .map(([args]) => args as { mode?: string; query?: string })
      .filter((args) => args.mode === "search");
    expect(searches[searches.length - 1]?.query).toBe("A title");

    // Pin the code row (title, code, date).
    const pins = [...document.querySelectorAll(".sdl-search-kind-pin")];
    act(() => (pins[1] as HTMLElement).click());

    // Clear the bar and ask again: the new default decides.
    const input = document.querySelector(
      "[data-sdl-search-input]"
    ) as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      requestDialogSearch();
      await new Promise((done) => setTimeout(done, 0));
    });

    searches = runPluginOp.mock.calls
      .map(([args]) => args as { mode?: string; query?: string })
      .filter((args) => args.mode === "search");
    expect(searches[searches.length - 1]?.query).toBe("SSIS-001");
  });

  it("leaves the query empty when the default kind has no field", async () => {
    mockOps({});
    await startSearch({}, { code: "SSIS-001" });

    expect(
      runPluginOp.mock.calls.some(
        ([args]) => (args as { mode?: string })?.mode === "search"
      )
    ).toBe(false);
    expect(toast).not.toHaveBeenCalled();
    expect(
      (document.querySelector("[data-sdl-search-input]") as HTMLInputElement)
        .value
    ).toBe("");
  });

  it("sends the selected category and site", async () => {
    mockOps({
      caps: () => ({ caps: { nyaasi: [{ id: "2000", name: "Movies" }] } }),
      indexers: () => ({ indexers: [{ id: "nyaasi", name: "nyaa" }] }),
      search: () => ({
        results: [{ title: "x", indexer: "nyaa", indexer_id: "nyaasi" }],
        count: 1,
      }),
    });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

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
        document.querySelector(".sdl-search-bar .btn-primary") as HTMLElement
      ).click();
    });

    expect(runPluginOp).toHaveBeenLastCalledWith({
      mode: "search",
      type: "jackett",
      query: "SSIS-001",
      cat: "2000",
      indexers: ["nyaasi"],
    });
  });

  it("offers the standard categories until a site is chosen", async () => {
    runPluginOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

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
    runPluginOp.mockResolvedValue({
      results: [
        { title: "free", download_volume: 0 },
        { title: "paid", download_volume: 1 },
      ],
      count: 2,
    });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });
    expect(document.querySelectorAll(".sdl-search-item")).toHaveLength(2);

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    const button = document.querySelector(
      "[data-sdl-only-free]"
    ) as HTMLButtonElement;
    act(() => button.click());

    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelectorAll(".sdl-search-item")).toHaveLength(1);
    expect(document.querySelector(".sdl-search-item-title")?.textContent).toBe(
      "free"
    );
    expect(document.querySelector(".sdl-search-header")?.textContent).toBe(
      "Search Results (1 / 2)"
    );
  });

  it("hides a result column but keeps the title", async () => {
    runPluginOp.mockResolvedValue({
      results: [
        { title: "x", size: 10, size_human: "10 GB", seeders: 3, leechers: 1 },
      ],
      count: 1,
    });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });
    expect(document.querySelectorAll(".sdl-search-item-size")).toHaveLength(1);

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    // The site picker is absent in this case (no sites configured), so find
    // the column group by its label instead of by menu position.
    const columns = [
      ...document.querySelectorAll<HTMLElement>(
        ".sdl-search-advanced .sdl-adv-group"
      ),
    ]
      .find(
        (group) =>
          group.querySelector(".sdl-adv-title")?.textContent === "Columns"
      )
      ?.querySelector<HTMLElement>(".sdl-adv-select");
    const optionFor = (text: string) =>
      [
        ...(columns?.querySelectorAll<HTMLElement>(".sdl-adv-option") ?? []),
      ].find((option) => option.querySelector("label")?.textContent === text);
    expect(optionFor("Title")?.querySelector("input")?.disabled).toBe(true);

    act(() => {
      (optionFor("Size")?.querySelector("input") as HTMLInputElement).click();
    });

    expect(document.querySelectorAll(".sdl-search-item-size")).toHaveLength(0);
    expect(document.querySelectorAll(".sdl-search-item-title")).toHaveLength(1);
  });

  it("hides dead torrents when the seeded button is on", async () => {
    runPluginOp.mockResolvedValue({
      results: [
        { title: "dead", seeders: 0 },
        { title: "alive", seeders: 4 },
        { title: "unknown" },
      ],
      count: 3,
    });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });
    expect(document.querySelectorAll(".sdl-search-item")).toHaveLength(3);

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    const button = document.querySelector(
      "[data-sdl-only-alive]"
    ) as HTMLButtonElement;
    act(() => button.click());

    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelectorAll(".sdl-search-item")).toHaveLength(2);
    const titles = [...document.querySelectorAll(".sdl-search-item-title")].map(
      (cell) => cell.textContent
    );
    expect(titles).toEqual(["alive", "unknown"]);
    expect(document.querySelector(".sdl-search-header")?.textContent).toBe(
      "Search Results (2 / 3)"
    );
  });

  it("quick-selects only the XXX categories", async () => {
    runPluginOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    const quick = document.querySelector(
      "[data-sdl-quick-xxx]"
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
        document.querySelector(".sdl-search-bar .btn-primary") as HTMLElement
      ).click();
    });
    expect(runPluginOp).toHaveBeenLastCalledWith({
      mode: "search",
      type: "jackett",
      query: "SSIS-001",
      cat: "6000,6010,6020,6030,6040,6045,6050,6060,6070,6080,6090",
      indexers: [],
    });

    // Pressing it again returns to every category.
    act(() => quick.click());
    expect(optionLabels(0)).toContain("2000 (Movies)");
    act(() => {
      (
        document.querySelector(".sdl-search-bar .btn-primary") as HTMLElement
      ).click();
    });
    expect(runPluginOp).toHaveBeenLastCalledWith({
      mode: "search",
      type: "jackett",
      query: "SSIS-001",
      cat: "",
      indexers: [],
    });
  });

  it("turns the XXX shortcut off when the categories are cleared", async () => {
    runPluginOp.mockResolvedValue({ results: [], count: 0 });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

    act(() => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    const quick = () =>
      document.querySelector("[data-sdl-quick-xxx]") as HTMLButtonElement;

    act(() => quick().click());
    expect(quick().getAttribute("aria-pressed")).toBe("true");

    // Choosing "all" empties the selection; the request is no longer XXX-only,
    // so the shortcut must not stay lit over an unfiltered request.
    clickOption(0, "All");
    expect(quick().getAttribute("aria-pressed")).toBe("false");
    expect(optionLabels(0)).toContain("2000 (Movies)");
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
    mockOps({
      caps: (args) => ({
        caps: Object.fromEntries(
          (args.indexers ?? []).map((id) => [id, caps[id] ?? []])
        ),
      }),
      indexers: () => ({
        indexers: [
          { id: "a", name: "Site A" },
          { id: "b", name: "Site B" },
        ],
      }),
      search: () => ({ results: [], count: 0 }),
    });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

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
    mockOps({
      indexers: () => ({ indexers: [{ id: "nyaasi", name: "Nyaa" }] }),
    });

    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });
    await settle();

    expect(runPluginOp).toHaveBeenCalledWith({
      mode: "indexers",
      provider: "jackett",
    });
    // Still closed: the prefetch is what the first open will reuse.
    expect(document.querySelector(".sdl-search-advanced")).toBeNull();
  });

  it("lists Jackett's configured sites", async () => {
    mockOps({
      indexers: () => ({ indexers: [{ id: "nyaasi", name: "Nyaa" }] }),
    });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

    await act(async () => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });

    expect(runPluginOp).toHaveBeenCalledWith({
      mode: "indexers",
      provider: "jackett",
    });
    const labels = [
      ...document.querySelectorAll(".sdl-search-advanced label"),
    ].map((label) => label.textContent);
    expect(labels).toContain("Nyaa");
  });

  it("filters the site list from the menu's search box", async () => {
    mockOps({
      indexers: () => ({
        indexers: [
          { id: "nyaasi", name: "Nyaa" },
          { id: "mteam", name: "M-Team" },
        ],
      }),
    });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

    await act(async () => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });

    const filter = optionGroup(1)?.querySelector(
      ".sdl-adv-menu-search input"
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
    runPluginOp.mockResolvedValue({
      results: [
        { title: "one", size: 10 },
        { title: "two", size: 30 },
        { title: "three", size: 20 },
      ],
      count: 3,
    });
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

    const titles = () =>
      [...document.querySelectorAll(".sdl-search-item-title")].map(
        (cell) => cell.textContent
      );
    const sizeHeader = [...document.querySelectorAll(".sdl-sort-btn")].find(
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

  it("pages the rows the filters leave, not the raw result count", async () => {
    // 100 results, 15 of them free: `onlyFree` leaves two pages of rows, and
    // the pager must not offer the eight pages of filtered-out rows.
    const results = Array.from({ length: 100 }, (_, index) => ({
      title: `SSIS-001 result ${index}`,
      download_volume: index < 15 ? 0 : 1,
    }));
    runPluginOp.mockResolvedValue({ results, count: 100 });

    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });
    await act(async () => {
      (
        document.querySelector('[aria-label="Advanced"]') as HTMLElement
      ).click();
    });
    await settle();
    await act(async () => {
      (document.querySelector("[data-sdl-only-free]") as HTMLElement).click();
    });
    await settle();

    // The last page the pager offers is page 2; it holds the remaining five.
    const buttons = document.querySelectorAll(".sdl-search-pager button");
    const last = buttons[buttons.length - 1] as HTMLButtonElement;
    await act(async () => {
      last.click();
    });

    expect(document.querySelectorAll(".sdl-search-item")).toHaveLength(5);
  });

  it("leaves the list empty when nothing was found", async () => {
    runPluginOp.mockResolvedValue({ results: [], count: 0 });

    await startSearch({}, { code: "SSIS-001", title: "A different title" });

    expect(document.querySelector(".sdl-search-header")?.textContent).toContain(
      "Search Results (0)"
    );
    expect(document.querySelectorAll(".sdl-search-item")).toHaveLength(0);
  });

  it("reports a failure as a toast instead of a row in the panel", async () => {
    runPluginOp.mockRejectedValue(new Error("backend down"));

    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

    expect(toast).toHaveBeenCalledWith(
      `${t("native.actions.search")} failed: backend down`,
      { variant: "danger" }
    );
    // Nothing is drawn in the dialog for it.
    expect(document.querySelectorAll(".alert")).toHaveLength(0);
    expect(getDialogSearchState().indexerHealth).toBeNull();
  });

  it("marks the indexer down when the failure is its connection", async () => {
    pluginErrorCode.mockReturnValue("indexer.requestFailed");
    runPluginOp.mockRejectedValue(new Error("indexer down"));

    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

    expect(toast).toHaveBeenCalled();
    // The action row hides its search button while this identity is down.
    expect(getDialogSearchState().indexerHealth?.down).toBe(true);
  });

  it("keeps a closed panel's indexer failure and ends its loading", async () => {
    pluginErrorCode.mockReturnValue("indexer.requestFailed");
    let reject!: (error: unknown) => void;
    runPluginOp.mockImplementation((args: { mode?: string }) =>
      args?.mode === "search"
        ? new Promise((_resolve, fail) => {
            reject = fail;
          })
        : Promise.resolve({ indexers: [], caps: {} })
    );

    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });
    cleanup();
    reject(new Error("indexer down"));
    await settle();

    // The failure is true of the indexer, whichever panel asked, so it is
    // remembered; the closed session's loading flag does not stay on.
    expect(getDialogSearchState().indexerHealth?.down).toBe(true);
    expect(getDialogSearchState().loading).toBe(false);
  });

  it("a later success clears the failure for the same indexer", async () => {
    pluginErrorCode.mockReturnValue("indexer.requestFailed");
    runPluginOp.mockImplementation((args: { mode?: string }) =>
      args?.mode === "search"
        ? Promise.reject(new Error("indexer down"))
        : Promise.resolve({ indexers: [], caps: {} })
    );
    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });
    expect(getDialogSearchState().indexerHealth?.down).toBe(true);

    pluginErrorCode.mockReturnValue(null);
    runPluginOp.mockImplementation((args: { mode?: string }) =>
      args?.mode === "search"
        ? Promise.resolve({ results: [], count: 0 })
        : Promise.resolve({ indexers: [], caps: {} })
    );
    await act(async () => {
      requestDialogSearch();
    });
    await settle();

    expect(getDialogSearchState().indexerHealth?.down).toBe(false);
  });

  it("pages a long list", async () => {
    const results = Array.from({ length: 25 }, (_, index) => ({
      title: `SSIS-001 result ${index}`,
    }));
    runPluginOp.mockResolvedValue({ results, count: 25 });

    await startSearch({}, { code: "SSIS-001", title: "SSIS-001" });

    expect(document.querySelectorAll(".sdl-search-item")).toHaveLength(10);
    const buttons = document.querySelectorAll(".sdl-search-pager button");
    const next = buttons[buttons.length - 1] as HTMLButtonElement;
    await act(async () => {
      next.click();
    });
    expect(document.querySelectorAll(".sdl-search-item")).toHaveLength(5);
  });
});

describe("the push lock", () => {
  const sceneItem = {
    endpoint: "https://box.test/graphql",
    scene: { id: "s1", code: "SSIS-001" },
  };
  const result = {
    title: "SSIS-001 the real one",
    magnet: "magnet:?xt=urn:btih:abc",
    indexer: "TorrentLeech",
    seeders: 3,
  };

  it("locks the push when the scene already has a download", async () => {
    mockOps({
      store: () => ({
        downloads: [
          {
            scene_key: "https://box.test/graphql:s1",
            status: "downloading",
            group: "active",
          },
        ],
      }),
      search: () => ({ results: [result], count: 1, query: "SSIS-001" }),
    });

    await startSearch(sceneItem, { code: "SSIS-001", title: "A title" });
    await settle();

    const locked = document.querySelector(".sdl-push-locked");
    expect(locked).not.toBeNull();
    // The row's status is a button: its tip/aria-label names the state, and a
    // running download spins. Pressing it opens the downloads page.
    expect(locked?.getAttribute("aria-label")).toBe("Downloading");
    expect(locked?.querySelector(".spinner-border")).not.toBeNull();
    const push = [
      ...document.querySelectorAll(".sdl-search-item-actions button"),
    ].find((node) => node.getAttribute("title") === "Push to DL");
    expect(push).toBeUndefined();
  });

  it("keeps the locked link on a completed download", async () => {
    mockOps({
      store: () => ({
        downloads: [
          {
            scene_key: "https://box.test/graphql:s1",
            status: "imported",
            group: "completed",
          },
        ],
      }),
      search: () => ({ results: [result], count: 1, query: "SSIS-001" }),
    });

    await startSearch(sceneItem, { code: "SSIS-001", title: "A title" });
    await settle();

    const locked = document.querySelector(".sdl-push-locked");
    expect(locked).not.toBeNull();
    expect(locked?.getAttribute("aria-label")).toBe("Done");
    expect(locked?.querySelector(".spinner-border")).toBeNull();
  });

  it.each([
    { status: "untracked", label: "Pending tracking" },
    { status: "waiting_release", label: "Waiting for release" },
    { status: "done", label: "Done" },
  ])("spins while a $status row still has background work", async ({
    status,
    label,
  }) => {
    mockOps({
      store: () => ({
        downloads: [
          {
            scene_key: "https://box.test/graphql:s1",
            status,
            group: "active",
            import_enabled: 1,
          },
        ],
      }),
      search: () => ({ results: [result], count: 1, query: "SSIS-001" }),
    });

    await startSearch(sceneItem, { code: "SSIS-001", title: "A title" });
    await settle();

    const locked = document.querySelector(".sdl-push-locked");
    expect(locked?.getAttribute("aria-label")).toBe(label);
    expect(locked?.querySelector(".spinner-border")).not.toBeNull();
  });

  it("warns instead of spinning when the row needs a look", async () => {
    // A finished-but-failed import is `done` with an error: the backend
    // groups it as attention, and the lock warns rather than spinning.
    mockOps({
      store: () => ({
        downloads: [
          {
            scene_key: "https://box.test/graphql:s1",
            status: "done",
            group: "attention",
            error: "downloaded, needs a look",
            import_enabled: 1,
          },
        ],
      }),
      search: () => ({ results: [result], count: 1, query: "SSIS-001" }),
    });

    await startSearch(sceneItem, { code: "SSIS-001", title: "A title" });
    await settle();

    const locked = document.querySelector(".sdl-push-locked");
    expect(locked?.getAttribute("aria-label")).toBe("Done");
    expect(locked?.querySelector(".spinner-border")).toBeNull();
  });

  it("warns when Whisparr blocked the import", async () => {
    mockOps({
      store: () => ({
        downloads: [
          {
            scene_key: "https://box.test/graphql:s1",
            status: "blocked",
            group: "error",
          },
        ],
      }),
      search: () => ({ results: [result], count: 1, query: "SSIS-001" }),
    });

    await startSearch(sceneItem, { code: "SSIS-001", title: "A title" });
    await settle();

    const locked = document.querySelector(".sdl-push-locked");
    expect(locked?.getAttribute("aria-label")).toBe("Import blocked");
    expect(locked?.querySelector(".spinner-border")).toBeNull();
  });

  it.each([
    "error",
    "cancelled",
  ])("still pushes from a %s download", async (status) => {
    mockOps({
      store: () => ({
        downloads: [
          {
            scene_key: "https://box.test/graphql:s1",
            status,
            group: "error",
          },
        ],
      }),
      search: () => ({ results: [result], count: 1, query: "SSIS-001" }),
    });

    await startSearch(sceneItem, { code: "SSIS-001", title: "A title" });
    await settle();

    expect(document.querySelector(".sdl-push-locked")).toBeNull();
    const push = [
      ...document.querySelectorAll(".sdl-search-item-actions button"),
    ].find((node) => node.getAttribute("title") === "Push to DL");
    expect(push).not.toBeUndefined();
  });

  it("disables the push for a scene already in the library", async () => {
    mockOps({
      store: () => ({ downloads: [] }),
      search: () => ({ results: [result], count: 1, query: "SSIS-001" }),
    });

    await startSearch(
      { ...sceneItem, state: "owned" },
      { code: "SSIS-001", title: "A title" }
    );
    await settle();

    const owned = document.querySelector(".sdl-push-owned");
    expect(owned).not.toBeNull();
    expect(
      owned?.querySelector(".sdl-push-main")?.hasAttribute("disabled")
    ).toBe(true);
    expect(
      owned?.querySelector(".sdl-push-caret")?.hasAttribute("disabled")
    ).toBe(true);
    expect(
      owned?.querySelector(".sdl-push-main")?.getAttribute("aria-label")
    ).toBe("In library");
  });

  it("names the scene when it pushes", async () => {
    mockOps({
      store: () => ({ downloads: [] }),
      // The answer names the manager that answered; the push carries it.
      search: () => ({
        results: [result],
        count: 1,
        query: "SSIS-001",
        provider: "prowlarr",
      }),
    });

    await startSearch(sceneItem, { code: "SSIS-001", title: "A title" });
    await settle();

    const push = [
      ...document.querySelectorAll(".sdl-search-item-actions button"),
    ].find((node) => node.getAttribute("title") === "Push to DL");
    await act(async () => {
      push?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((done) => setTimeout(done, 0));
    });

    const call = runPluginOp.mock.calls.find(
      ([args]) => (args as { mode?: string })?.mode === "push_download"
    );
    expect(call?.[0]).toMatchObject({
      endpoint: "https://box.test/graphql",
      scene_id: "s1",
      title: "SSIS-001 the real one",
      code: "SSIS-001",
      indexer: "TorrentLeech",
      indexer_type: "prowlarr",
    });
  });
});
