// @vitest-environment jsdom
/**
 * The import-options dialog: a read-only view of Stash's Identify defaults
 * and of the per-source overrides, with no way to write either.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { setLocale, setNativeFormatter } from "@/lib/i18n";
import { resetStashBoxesCache } from "@/data/source-rows";
import { installReactDom } from "./helpers/react-dom";

const api = vi.hoisted(() => ({
  callGQL: vi.fn(
    (..._args: unknown[]): Promise<Record<string, unknown>> =>
      Promise.resolve({})
  ),
  runPluginOp: vi.fn(
    (..._args: unknown[]): Promise<Record<string, unknown>> =>
      Promise.resolve({ boxes: [] })
  ),
}));
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => api.callGQL(...args),
}));
vi.mock("@/api/plugin-op", () => ({
  runPluginOp: (...args: unknown[]) => api.runPluginOp(...args),
  storeOp: (op: string, payload?: Record<string, unknown>) =>
    api.runPluginOp(
      payload === undefined
        ? { mode: "store", op }
        : { mode: "store", op, payload }
    ),
}));
vi.mock("@/ui/toast", () => ({ toast: vi.fn() }));

import { ImportIdentifySetting } from "@/features/settings/import/import-identify";

/**
 * Stash's catalogs, as the bridge would hand them over: the one label the
 * dialog composes into "Use default (…)". Everything else falls back to the
 * id, which the dialog then replaces with its English fallback word.
 */
const NATIVE: Record<string, string> = {
  "actions.use_default": "Use default",
  "actions.merge": "Merge",
  "actions.overwrite": "Overwrite",
  "actions.ignore": "Ignore",
  true: "True",
  false: "False",
};

const ENDPOINT = "https://stashdb.org/graphql";
const BOXES = [
  { name: "StashDB", endpoint: ENDPOINT },
  { name: "JavStash", endpoint: "https://javstash.org/graphql" },
];
const SOURCES = [
  {
    source: { stash_box_endpoint: ENDPOINT },
    // Everything inherits except the two switches.
    options: {
      fieldOptions: null,
      performerGenders: null,
      setCoverImage: true,
      setOrganized: false,
      skipMultipleMatches: false,
    },
  },
];

function answer(query: string): Record<string, unknown> {
  if (query.includes("configureDefaults")) return {};
  return {
    configuration: {
      defaults: { identify: { sources: SOURCES, options: null } },
    },
  };
}

function sourceRows(): Record<string, unknown> {
  return {
    boxes: BOXES.map((box) => ({
      ...box,
      listed: true,
      enabled: true,
      status: "ok",
      version: "v0.10.3",
      build_type: "OFFICIAL",
    })),
  };
}

async function settle(turns = 8): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

async function mount(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(
      React.createElement(ImportIdentifySetting)
    ).container;
    await settle(6);
  });
  const open = [...container.querySelectorAll("button")].find(
    (node) => node.textContent === "View…"
  );
  await act(async () => {
    (open as HTMLButtonElement).click();
    await settle();
  });
  return container;
}

async function openTab(container: HTMLElement, name: string): Promise<void> {
  const tab = [...container.querySelectorAll("button")].find(
    (node) => node.textContent === name
  );
  await act(async () => {
    (tab as HTMLButtonElement).click();
    await settle();
  });
}

function modal(): HTMLElement {
  return document.querySelector(".modal.show") as HTMLElement;
}

function tableRows(index: number): HTMLTableRowElement[] {
  const table = modal().querySelectorAll(".sdl-identify-table")[index];
  return [...(table?.querySelectorAll<HTMLTableRowElement>("tbody tr") ?? [])];
}

/** The three default options (genders, cover, organized). */
function optionRows(): HTMLTableRowElement[] {
  return tableRows(0);
}

/** The eleven field strategies. */
function rows(): HTMLTableRowElement[] {
  return tableRows(1);
}

beforeEach(() => {
  setLocale("");
  installReactDom();
  setNativeFormatter(({ id }) => NATIVE[id] ?? id);
  resetStashBoxesCache();
  api.callGQL.mockReset();
  api.callGQL.mockImplementation((query: unknown) =>
    Promise.resolve(answer(String(query)))
  );
  api.runPluginOp.mockReset();
  api.runPluginOp.mockResolvedValue(sourceRows());
});

afterEach(() => {
  cleanup();
  setNativeFormatter(null);
});

describe("the import options dialog", () => {
  it("shows Stash's defaults with no way to change them", async () => {
    await mount();
    expect(modal()).not.toBeNull();
    expect(optionRows()).toHaveLength(3);
    expect(rows()).toHaveLength(11);
    // Stash's server defaults: merge, and no creation for the creatable fields.
    expect(rows()[0]?.children[1]?.textContent).toBe("Merge");
    expect(rows()[7]?.children[2]?.textContent).toBe("False");
    // All six genders, the cover on and the organized flag off, as text.
    const genders = optionRows()[0]?.children[1]?.textContent ?? "";
    expect(genders.split("·").length).toBeGreaterThanOrEqual(6);
    expect(optionRows()[0]?.children[0]?.textContent).toContain("genders");
    expect(optionRows()[1]?.children[1]?.textContent).toBe("True");
    expect(optionRows()[2]?.children[1]?.textContent).toBe("False");
    // Read-only: the footer only says where to change things.
    const footer = modal().querySelector(".modal-footer");
    expect(footer?.textContent).toContain("Read-only");
    expect(footer?.querySelectorAll("button")).toHaveLength(0);
    expect(
      api.callGQL.mock.calls.every(
        (call) => !String(call[0]).includes("configureDefaults")
      )
    ).toBe(true);
  });

  it("shows a source's overrides as inherited values", async () => {
    const container = await mount();
    await openTab(container, "StashDB");
    expect(optionRows()).toHaveLength(3);
    expect(rows()).toHaveLength(11);
    // Title inherits the default merge strategy.
    expect(rows()[0]?.children[1]?.textContent).toBe("Use default (Merge)");
    // The two switches are the source's own values.
    expect(optionRows()[1]?.children[1]?.textContent).toBe("True");
    expect(optionRows()[2]?.children[1]?.textContent).toBe("False");
    // A field that inherits reads the inherited create-missing value.
    const studio = rows()[7];
    expect(studio?.children[2]?.textContent).toBe("Use default (False)");
    // JavStash is offered as a tab but its options inherit everything.
    await openTab(container, "JavStash");
    expect(rows()[0]?.children[1]?.textContent).toBe("Use default (Merge)");
  });

  it("shows an empty source field entry as merge/no, not as inheritance", async () => {
    const identify = {
      options: {
        fieldOptions: [
          { field: "studio", strategy: "OVERWRITE", createMissing: true },
        ],
      },
      sources: [
        {
          source: { stash_box_endpoint: ENDPOINT },
          options: {
            fieldOptions: [
              { field: "studio", strategy: null, createMissing: null },
            ],
          },
        },
      ],
    };
    api.callGQL.mockImplementation((query: unknown) =>
      Promise.resolve(
        String(query).includes("configureDefaults")
          ? {}
          : { configuration: { defaults: { identify } } }
      )
    );
    const container = await mount();
    await openTab(container, "StashDB");
    const studio = rows()[7];
    expect(studio?.children[1]?.textContent).toBe("Not set (treated as Merge)");
    expect(studio?.children[2]?.textContent).toBe("Not set (treated as False)");
  });

  it("inherits the default layer when the source has no entry for the field", async () => {
    const identify = {
      options: {
        fieldOptions: [
          { field: "studio", strategy: "OVERWRITE", createMissing: true },
        ],
      },
      sources: [
        {
          source: { stash_box_endpoint: ENDPOINT },
          options: {
            fieldOptions: [
              { field: "tags", strategy: "MERGE", createMissing: false },
            ],
          },
        },
      ],
    };
    api.callGQL.mockImplementation((query: unknown) =>
      Promise.resolve(
        String(query).includes("configureDefaults")
          ? {}
          : { configuration: { defaults: { identify } } }
      )
    );
    const container = await mount();
    await openTab(container, "StashDB");
    const studio = rows()[7];
    expect(studio?.children[1]?.textContent).toBe("Use default (Overwrite)");
    expect(studio?.children[2]?.textContent).toBe("Use default (True)");
  });
});
