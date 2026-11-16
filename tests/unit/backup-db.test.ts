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

const api = vi.hoisted(() => ({ run: vi.fn() }));

vi.mock("@/api/plugin-op", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/plugin-op")>();
  return { ...actual, runPluginOp: (...args: unknown[]) => api.run(...args) };
});

import { BackupDbSetting } from "@/features/settings/backup-db";

const SNAPSHOT = {
  token: "0123456789abcdef0123456789abcdef",
  file: ".backup-0123456789abcdef0123456789abcdef.sqlite",
  url: "/plugin/stashDiscoverLite/assets/.backup-0123456789abcdef0123456789abcdef.sqlite",
  bytes: 2048,
};

beforeEach(() => {
  setLocale("");
  api.run.mockReset();
  api.run.mockImplementation((args: { op?: string }) => {
    if (args?.op === "backup.create") return Promise.resolve(SNAPSHOT);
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
  it("shows the snapshot it made", async () => {
    const container = await open();
    expect(container.textContent).toContain(SNAPSHOT.file);
    expect(container.textContent).toContain("2 KB");
  });

  it("deletes the temporary file once the download starts", async () => {
    const container = await open();
    const download = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Download"
    ) as HTMLButtonElement;
    await act(async () => {
      download.click();
      for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
    });
    expect(
      api.run.mock.calls.some(
        ([args]) =>
          (args as { op?: string })?.op === "backup.cleanup" &&
          (args as { payload?: { token?: string } })?.payload?.token ===
            SNAPSHOT.token
      )
    ).toBe(true);
    expect(container.textContent).toContain("the temporary file is gone");
  });

  it("cleans up when the dialog is closed without downloading", async () => {
    const container = await open();
    const close = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Close"
    ) as HTMLButtonElement;
    await act(async () => {
      close.click();
      for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
    });
    expect(
      api.run.mock.calls.some(
        ([args]) => (args as { op?: string })?.op === "backup.cleanup"
      )
    ).toBe(true);
  });
});
