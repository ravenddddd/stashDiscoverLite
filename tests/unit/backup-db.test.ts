// @vitest-environment jsdom
/**
 * The backup dialog: it asks for a snapshot, offers it, and makes sure the
 * temporary file does not outlive the download.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";

const api = vi.hoisted(() => ({ run: vi.fn(), toast: vi.fn() }));

vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => api.toast(...args),
}));

vi.mock("@/api/plugin-op", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/plugin-op")>();
  return {
    ...actual,
    runPluginOp: (...args: unknown[]) => api.run(...args),
    storeOp: (op: string, payload?: Record<string, unknown>) =>
      api.run(
        payload === undefined
          ? { mode: "store", op }
          : { mode: "store", op, payload }
      ),
  };
});

import { BackupDbSetting } from "@/features/settings/database/backup";

const SNAPSHOT = {
  token: "0123456789abcdef0123456789abcdef",
  file: ".backup-0123456789abcdef0123456789abcdef.sqlite",
  url: "/plugin/stashDiscoverLite/assets/.backup-0123456789abcdef0123456789abcdef.sqlite",
  bytes: 2048,
};

const EXPORTED = {
  file: "stashDiscoverLite-20261116-101500.sqlite",
  path: "/backups/stashDiscoverLite-20261116-101500.sqlite",
  bytes: 4096,
};

beforeEach(() => {
  setLocale("");
  api.run.mockReset();
  api.toast.mockClear();
  api.run.mockImplementation((args: { op?: string }) => {
    if (args?.op === "backup.target") {
      return Promise.resolve({ ok: true, dir: "/backups", detail: "" });
    }
    if (args?.op === "backup.create") return Promise.resolve(SNAPSHOT);
    if (args?.op === "backup.export") return Promise.resolve(EXPORTED);
    return Promise.resolve({ removed: true });
  });
  installReactDom();
});

afterEach(() => {
  cleanup();
});

async function open(): Promise<HTMLElement> {
  let container: HTMLElement = document.createElement("div");
  await act(async () => {
    container = render(React.createElement(BackupDbSetting)).container;
    for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
  });
  const button = container.querySelector(".sdl-backup-open") as HTMLElement;
  await act(async () => {
    button.click();
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
  });
  return container;
}

describe("the backup dialog", () => {
  it("touches nothing until an action is chosen", async () => {
    const container = await open();
    expect(container.textContent).toContain("Stash backup directory: /backups");
    const ops = api.run.mock.calls.map(
      ([args]) => (args as { op?: string })?.op
    );
    expect(ops).toEqual(["backup.target"]);
  });

  it("writes a copy into Stash's backup directory and says so", async () => {
    const container = await open();
    const exportButton = container.querySelector(
      ".sdl-backup-export"
    ) as HTMLButtonElement;
    await act(async () => {
      exportButton.click();
      for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
    });
    expect(container.textContent).toContain(EXPORTED.file);
    expect(container.textContent).toContain("4 KB");
    expect(api.toast).toHaveBeenCalledWith(
      `Backup written: ${EXPORTED.file} (4 KB)`
    );
  });

  it("downloads a temporary copy and deletes it", async () => {
    const container = await open();
    const download = container.querySelector(
      ".sdl-backup-download"
    ) as HTMLButtonElement;
    await act(async () => {
      download.click();
      for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
    });
    expect(
      api.run.mock.calls.some(
        ([args]) => (args as { op?: string })?.op === "backup.create"
      )
    ).toBe(true);
    expect(
      api.run.mock.calls.some(
        ([args]) =>
          (args as { op?: string })?.op === "backup.cleanup" &&
          (args as { payload?: { token?: string } })?.payload?.token ===
            SNAPSHOT.token
      )
    ).toBe(true);
    expect(download.disabled).toBe(true);
  });

  it("says why a failure failed, in the dialog only", async () => {
    api.run.mockImplementation((args: { op?: string }) => {
      if (args?.op === "backup.target") {
        return Promise.resolve({ ok: true, dir: "/backups", detail: "" });
      }
      return Promise.reject(new Error("disk full"));
    });
    const container = await open();
    await act(async () => {
      (
        container.querySelector(".sdl-backup-export") as HTMLButtonElement
      ).click();
      for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
    });
    expect(container.textContent).toContain("Backup failed: disk full");
    // A toast under the modal would report the same failure twice.
    expect(api.toast).not.toHaveBeenCalledWith("Backup failed: disk full", {
      variant: "danger",
    });
  });
});
