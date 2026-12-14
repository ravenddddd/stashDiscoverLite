// @vitest-environment jsdom
/**
 * The database import row and its dialog.
 *
 * The list marks snapshots this build cannot take; the import itself is one
 * op call whose failure keeps the dialog open with the reason.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

const api = vi.hoisted(() => ({
  listBackups: vi.fn(),
  restoreBackup: vi.fn(),
}));
vi.mock("@/api/backup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/backup")>()),
  listBackups: api.listBackups,
  restoreBackup: api.restoreBackup,
}));

import { ImportDbSetting } from "@/features/settings/database/import";
import { setLocale } from "@/lib/i18n";

const EXPORTED = {
  name: "stashDiscoverLite-20261211-083000.sqlite",
  at: Date.UTC(2026, 11, 11, 8, 30),
  bytes: 2048,
  schema: 58,
  importable: true,
};

const NEWER = {
  name: "stashDiscoverLite-20261212-090000.sqlite",
  at: Date.UTC(2026, 11, 12, 9, 0),
  bytes: 4096,
  schema: 99,
  importable: false,
};

const BROKEN = {
  name: "stashDiscoverLite-20261213-090000.sqlite",
  at: Date.UTC(2026, 11, 13, 9, 0),
  bytes: 128,
  schema: null,
  importable: false,
};

beforeEach(() => {
  setLocale("");
  api.listBackups.mockReset();
  api.restoreBackup.mockReset();
  api.listBackups.mockResolvedValue({
    ok: true,
    dir: "/backups",
    files: [NEWER, EXPORTED],
    active_downloads: 2,
  });
});

afterEach(cleanup);

async function flush(): Promise<void> {
  for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
}

async function open(): Promise<HTMLElement> {
  const container = render(React.createElement(ImportDbSetting)).container;
  await act(async () => {
    fireEvent.click(container.querySelector(".sdl-import-open") as Element);
    await flush();
  });
  return container;
}

function checks(container: HTMLElement): HTMLInputElement[] {
  return [
    ...container.querySelectorAll('.form-check input[type="radio"]'),
  ] as HTMLInputElement[];
}

function confirmButton(container: HTMLElement): HTMLButtonElement {
  const buttons = [
    ...container.querySelectorAll(".modal-footer button"),
  ] as HTMLButtonElement[];
  return buttons[buttons.length - 1] as HTMLButtonElement;
}

describe("the database import dialog", () => {
  it("lists the snapshots, marks the newer one and warns about downloads", async () => {
    const container = await open();
    expect(checks(container)).toHaveLength(2);
    expect(container.textContent).toContain("schema v99");
    expect(container.textContent).toContain("2 downloads are still running");
    // The newer row cannot be chosen; the older one can.
    expect(checks(container)[0]?.disabled).toBe(true);
    expect(checks(container)[1]?.disabled).toBe(false);
    // The backup-first switch starts on.
    const toggle = container.querySelector(
      "input[type=checkbox]"
    ) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    // Nothing chosen yet.
    expect(confirmButton(container).disabled).toBe(true);
  });

  it("shows the native loading panel while the list is read", async () => {
    api.listBackups.mockReturnValue(new Promise(() => {}));
    const container = await open();
    expect(container.querySelector(".LoadingIndicator")).not.toBeNull();
  });

  it("explains a file it cannot read", async () => {
    api.listBackups.mockResolvedValue({
      ok: true,
      dir: "/backups",
      files: [BROKEN],
      active_downloads: 0,
    });
    const container = await open();
    expect(container.textContent).toContain("cannot be imported");
    expect(checks(container)[0]?.disabled).toBe(true);
  });

  it("imports the chosen snapshot and shows a refused task", async () => {
    const wire = JSON.stringify([
      {
        message: JSON.stringify({
          code: "common.taskRunning",
          params: { task: "Sync" },
        }),
      },
    ]);
    api.restoreBackup.mockRejectedValue(new Error(wire));
    const container = await open();
    await act(async () => {
      fireEvent.click(checks(container)[1] as HTMLInputElement);
    });
    expect(confirmButton(container).disabled).toBe(false);

    await act(async () => {
      fireEvent.click(confirmButton(container));
      await flush();
    });
    expect(api.restoreBackup).toHaveBeenCalledWith(EXPORTED.name, true);
    expect(container.textContent).toContain("A Sync task is running");
  });
});
