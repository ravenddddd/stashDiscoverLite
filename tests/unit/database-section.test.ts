// @vitest-environment jsdom
/**
 * The settings page's database section.
 *
 * The numbers are the server's; what this pins is the page's own rules: a
 * destructive action arms before it runs, the full reset stays disabled until
 * the word RESET is typed, and the reset goes out with that word so the
 * backend can refuse a bare click.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import {
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setDiscoverBridge } from "@/stores/discover-bridge";
import { DatabaseSection } from "@/features/settings/database";

const { readDatabaseStats, runDatabaseMaintenance, clearDatabase } = vi.hoisted(
  () => ({
    readDatabaseStats: vi.fn(),
    runDatabaseMaintenance: vi.fn(),
    clearDatabase: vi.fn(),
  })
);

vi.mock("@/api/maintenance", () => ({
  readDatabaseStats,
  runDatabaseMaintenance,
  clearDatabase,
}));

const stats = {
  file_bytes: 2 * 1024 * 1024,
  wal_bytes: 400 * 1024,
  page_count: 512,
  free_bytes: 64 * 1024,
  journal_mode: "wal",
  quick_check: ["ok"],
  healthy: true,
  schema_version: 28,
  schema_expected: 28,
  schema_ok: true,
  disk_free_bytes: 500 * 1024 * 1024,
};

beforeEach(() => {
  setLocale("");
  vi.clearAllMocks();
  readDatabaseStats.mockResolvedValue(stats);
  runDatabaseMaintenance.mockResolvedValue({
    action: "vacuum",
    before_bytes: 1,
    after_bytes: 1,
    wal_bytes: 0,
  });
  clearDatabase.mockResolvedValue({ what: "all", removed: -1 });
});

afterEach(cleanup);

async function mount(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = renderTree(React.createElement(DatabaseSection)).container;
    await Promise.resolve();
    await Promise.resolve();
  });
  return container;
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(
    (node) => (node.textContent || "").trim() === label
  );
  if (!found) throw new Error(`no button ${label}`);
  return found as HTMLButtonElement;
}

describe("DatabaseSection", () => {
  it("draws the file's numbers and its tables", async () => {
    const container = await mount();
    const values = [...container.querySelectorAll(".sdl-metric-value")].map(
      (node) => node.textContent
    );
    expect(values).toContain("2.0 MB");
    expect(values).toContain("400 KB");
    expect(values).toContain("wal");
    expect(values).toContain("512");
  });

  it("hides compaction while the free pages are few", async () => {
    // 64 KB of freelist is not worth rebuilding the file for; the row
    // appears only once the reclaimable figure passes the threshold.
    const container = await mount();
    expect(
      [...container.querySelectorAll("button")].some(
        (node) => (node.textContent || "").trim() === "Compact"
      )
    ).toBe(false);
  });

  it("runs a destructive action only after the dialog says so", async () => {
    readDatabaseStats.mockResolvedValue({
      ...stats,
      free_bytes: 60 * 1024 * 1024,
    });
    const container = await mount();
    fireEvent.click(button(container, "Compact"));
    expect(runDatabaseMaintenance).not.toHaveBeenCalled();
    fireEvent.click(button(container, "Confirm"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(runDatabaseMaintenance).toHaveBeenCalledWith("vacuum");
  });

  it("asks for the reset word in the confirmation dialog", async () => {
    const container = await mount();
    fireEvent.click(button(container, "Reset everything"));

    // The dialog is open, and its confirm starts disabled: the row's button
    // only opens the dialog.
    const input = container.querySelector(
      ".sdl-db-reset-word"
    ) as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(button(container, "Confirm").disabled).toBe(true);

    fireEvent.change(input, { target: { value: "RESET" } });
    expect(button(container, "Confirm").disabled).toBe(false);
    fireEvent.click(button(container, "Confirm"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(clearDatabase).toHaveBeenCalledWith({
      what: "all",
      confirm: "RESET",
    });
  });

  it("reloads the Discover lists after a destructive action", async () => {
    const reload = vi.fn();
    setDiscoverBridge({ reload });
    const container = await mount();
    fireEvent.click(button(container, "Reset everything"));
    const input = container.querySelector(
      ".sdl-db-reset-word"
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "RESET" } });
    fireEvent.click(button(container, "Confirm"));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(clearDatabase).toHaveBeenCalled();
    // The cleared rows must leave the Discover page too.
    expect(reload).toHaveBeenCalled();
  });

  it("says when the database cannot be read", async () => {
    readDatabaseStats.mockRejectedValue(new Error("unavailable"));
    const container = await mount();
    expect(container.textContent).toContain("Database unavailable");
  });

  it("links the schema version to its documentation", async () => {
    const container = await mount();
    const link = container.querySelector(
      ".sdl-metric-link"
    ) as HTMLAnchorElement | null;
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toContain("/doc/schema.md");
    expect(link?.target).toBe("_blank");
  });

  it("shows both versions when the file lags the code", async () => {
    readDatabaseStats.mockResolvedValue({
      ...stats,
      schema_version: 27,
      schema_ok: false,
    });
    const container = await mount();
    const values = [...container.querySelectorAll(".sdl-metric-value")].map(
      (node) => node.textContent
    );
    expect(values).toContain("27 ≠ 28");
  });
});
