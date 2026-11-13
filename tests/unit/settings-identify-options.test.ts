// @vitest-environment jsdom
/**
 * The import-options dialog: Stash's Identify defaults and the per-source
 * overrides, read and written back with everything else preserved.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";

const api = vi.hoisted(() => ({
  callGQL: vi.fn(
    (..._args: unknown[]): Promise<Record<string, unknown>> =>
      Promise.resolve({})
  ),
}));
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => api.callGQL(...args),
}));
vi.mock("@/ui/toast", () => ({ toast: vi.fn() }));

import { ImportIdentifySetting } from "@/features/settings/import-identify";

const ENDPOINT = "https://stashdb.org/graphql";
const BOXES = [
  { name: "StashDB", endpoint: ENDPOINT },
  { name: "JavStash", endpoint: "https://javstash.org/graphql" },
];
const SOURCES = [
  {
    source: { stash_box_endpoint: ENDPOINT },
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
      general: { stashBoxes: BOXES },
      defaults: { identify: { sources: SOURCES, options: null } },
    },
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
    (node) => node.textContent === "Edit…"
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

function control(suffix: string): HTMLSelectElement {
  return document.querySelector(
    `[id="sdl-identify-${ENDPOINT}-${suffix}"]`
  ) as HTMLSelectElement;
}

async function choose(node: HTMLSelectElement, value: string): Promise<void> {
  await act(async () => {
    node.value = value;
    node.dispatchEvent(new Event("change", { bubbles: true }));
    await settle(4);
  });
}

async function save(container: HTMLElement): Promise<void> {
  const button = [...container.querySelectorAll("button")].find(
    (node) => node.textContent === "Save"
  );
  await act(async () => {
    (button as HTMLButtonElement).click();
    await settle();
  });
}

function writeInput(): {
  identify: {
    sources: Array<Record<string, never>>;
    options: Record<string, unknown>;
  };
} {
  const write = api.callGQL.mock.calls.find((call) =>
    String(call[0]).includes("configureDefaults")
  );
  expect(write).toBeTruthy();
  return (
    write?.[1] as {
      input: {
        identify: {
          sources: Array<Record<string, never>>;
          options: Record<string, unknown>;
        };
      };
    }
  ).input;
}

beforeEach(() => {
  setLocale("");
  installReactDom();
  api.callGQL.mockReset();
  api.callGQL.mockImplementation((query: unknown) =>
    Promise.resolve(answer(String(query)))
  );
});

afterEach(() => {
  cleanup();
});

describe("the import options dialog", () => {
  it("shows Stash's defaults and writes the strategies back", async () => {
    const container = await mount();
    const modal = document.querySelector(".modal.show");
    expect(modal).not.toBeNull();
    const rows = modal?.querySelectorAll(".sdl-identify-table tbody tr");
    expect(rows).toHaveLength(11);
    const selects = [
      ...(modal?.querySelectorAll("select.sdl-identify-strategy") ?? []),
    ] as HTMLSelectElement[];
    // Title opens at Stash's dialog default: overwrite.
    expect(selects[0]?.value).toBe("OVERWRITE");
    // Six gender checkboxes, all on, and the cover switch on.
    expect(
      modal?.querySelectorAll('[id^="sdl-identify-gender-"]')
    ).toHaveLength(6);
    expect(
      (modal?.querySelector("#sdl-identify-cover") as HTMLInputElement)?.checked
    ).toBe(true);
    expect(
      (modal?.querySelector("#sdl-identify-organized") as HTMLInputElement)
        ?.checked
    ).toBe(false);

    // Change the title strategy and mark scenes organised, then save.
    const title = selects[0] as HTMLSelectElement;
    await act(async () => {
      title.value = "IGNORE";
      title.dispatchEvent(new Event("change", { bubbles: true }));
      (
        modal?.querySelector("#sdl-identify-organized") as HTMLInputElement
      ).click();
      await settle(4);
    });
    await save(container);

    const input = writeInput();
    expect(input.identify.sources).toEqual(SOURCES);
    const options = input.identify.options as {
      fieldOptions: Array<{
        field: string;
        strategy: string;
        createMissing?: boolean;
      }>;
      performerGenders: string[];
      setCoverImage: boolean;
      setOrganized: boolean;
    };
    const titleOption = options.fieldOptions.find(
      (entry) => entry.field === "title"
    );
    expect(titleOption?.strategy).toBe("IGNORE");
    const studio = options.fieldOptions.find(
      (entry) => entry.field === "studio"
    );
    expect(studio?.strategy).toBe("MERGE");
    expect(studio?.createMissing).toBe(true);
    expect(options.performerGenders).toHaveLength(6);
    expect(options.setCoverImage).toBe(true);
    expect(options.setOrganized).toBe(true);
  });

  it("edits one source's overrides and creates nothing else", async () => {
    const container = await mount();
    await openTab(container, "StashDB");

    // A source starts out inheriting every option.
    const title = control("title-strategy");
    expect(title).toBeTruthy();
    expect(title.value).toBe("");
    expect(title.options[0]?.textContent).toContain("Use default");
    expect(title.options[0]?.textContent).toContain("Overwrite");

    await choose(title, "IGNORE");
    // The create-missing cell only appears once the row stops inheriting.
    expect(control("studio-create")).toBeNull();
    await choose(control("studio-strategy"), "MERGE");
    const studio = control("studio-create");
    expect(studio.value).toBe("");
    await choose(studio, "false");
    await choose(control("cover"), "false");
    await save(container);

    const sources = writeInput().identify.sources as unknown as Array<{
      source: Record<string, unknown>;
      options: Record<string, unknown>;
    }>;
    // JavStash was shown but never touched, so it is not added.
    expect(sources).toHaveLength(1);
    expect(sources[0]?.source).toEqual({ stash_box_endpoint: ENDPOINT });
    expect(sources[0]?.options.fieldOptions).toEqual([
      { field: "title", strategy: "IGNORE" },
      { field: "studio", strategy: "MERGE", createMissing: false },
    ]);
    expect(sources[0]?.options.setCoverImage).toBe(false);
    // An option we do not show survives the write.
    expect(sources[0]?.options.skipMultipleMatches).toBe(false);
    // Inherited values are dropped, not written as null.
    expect(sources[0]?.options.performerGenders).toBeUndefined();
  });
});
