// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { setLocale } from "@/lib/i18n";

const check = vi.hoisted(() => vi.fn());
vi.mock("@/api/downloader", () => ({ downloaderCheck: check }));
const settingsApi = vi.hoisted(() => ({
  setAutoArmed: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));
vi.mock("@/features/settings/sources/auto-check", async () => {
  const actual = await vi.importActual<
    typeof import("@/features/settings/sources/auto-check")
  >("@/features/settings/sources/auto-check");
  return { ...actual, setAutoArmed: settingsApi.setAutoArmed };
});

import { DownloaderDialog } from "@/features/settings/providers/downloader-dialog";

const QB = {
  qbittorrentUrl: "http://qb:8080",
  qbittorrentUsername: "u",
  qbittorrentPassword: "p",
  qbittorrentAuthMode: "credential",
  qbittorrentToken: "",
};

const TRANSMISSION = {
  transmissionUrl: "http://tr:9091",
  transmissionUsername: "u",
  transmissionPassword: "p",
};

function mount(
  settings: Record<string, unknown>,
  kind: string,
  onSave = vi.fn()
): HTMLElement {
  return render(
    React.createElement(DownloaderDialog, {
      settings,
      kind,
      onClose: () => undefined,
      onSave,
    })
  ).container;
}

function button(container: HTMLElement, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === text
  );
  if (!found) throw new Error(`missing button: ${text}`);
  return found as HTMLButtonElement;
}

async function testAndWait(container: HTMLElement): Promise<void> {
  fireEvent.click(button(container, "Connection test"));
  await waitFor(() => expect(check).toHaveBeenCalled());
  await waitFor(() =>
    expect(button(container, "Connection test").disabled).toBe(false)
  );
}

beforeEach(() => {
  check.mockReset();
  settingsApi.setAutoArmed.mockReset();
  settingsApi.setAutoArmed.mockResolvedValue(undefined);
  installReactDom();
  setLocale("");
});

afterEach(cleanup);

describe("the downloader dialog", () => {
  it("does not test on its own and gates Save on a passing test", async () => {
    check.mockResolvedValue({ state: "ok", version: "v5.2.0" });
    const container = mount(QB, "qbittorrent");
    expect(check).not.toHaveBeenCalled();
    expect(button(container, "Save").disabled).toBe(true);

    await testAndWait(container);
    expect(button(container, "Save").disabled).toBe(false);
    expect(settingsApi.setAutoArmed).toHaveBeenCalledWith(
      "qbittorrentAutoCheck",
      true,
      expect.any(String)
    );
  });

  it("opens on the row's connected state without testing", () => {
    const container = render(
      React.createElement(DownloaderDialog, {
        settings: QB,
        kind: "qbittorrent",
        known: { state: "ok", version: "v5.3.0" },
        onClose: () => undefined,
        onSave: () => undefined,
      })
    ).container;
    expect(check).not.toHaveBeenCalled();
    expect(button(container, "Save").disabled).toBe(false);
    expect(container.querySelector(".badge")?.textContent).toBe("Connected");
  });

  it("keeps the account fields on an older qBittorrent", async () => {
    check.mockResolvedValue({ state: "ok", version: "v4.6.2" });
    const container = mount(QB, "qbittorrent");
    // Before the test the version is unknown, so the choice is offered.
    expect(container.querySelector("#sdl-dl-auth")).not.toBeNull();
    await testAndWait(container);
    await waitFor(() =>
      expect(container.querySelector("#sdl-dl-auth")).toBeNull()
    );
    expect(container.querySelector("#sdl-dl-user")).not.toBeNull();
    expect(container.querySelector("#sdl-dl-pass")).not.toBeNull();
  });

  it("offers a token on 5.2 and saves it after a fresh test", async () => {
    check.mockResolvedValue({ state: "ok", version: "v5.2.0" });
    const onSave = vi.fn();
    const container = mount(QB, "qbittorrent", onSave);
    await testAndWait(container);
    fireEvent.change(container.querySelector("#sdl-dl-auth") as Element, {
      target: { value: "token" },
    });
    await waitFor(() =>
      expect(container.querySelector("#sdl-dl-token")).not.toBeNull()
    );
    expect(container.querySelector("#sdl-dl-user")).toBeNull();
    // The pick changed the draft, so the old answer no longer counts.
    expect(button(container, "Save").disabled).toBe(true);
    fireEvent.change(container.querySelector("#sdl-dl-token") as Element, {
      target: { value: "qbt_abc123" },
    });
    await testAndWait(container);
    fireEvent.click(button(container, "Save"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        qbittorrentAuthMode: "token",
        qbittorrentToken: "qbt_abc123",
        qbittorrentUrl: "http://qb:8080",
      })
    );
  });

  it("binds the answer to the values it tested", async () => {
    let finish!: (value: unknown) => void;
    check.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const container = mount(QB, "qbittorrent");
    fireEvent.click(button(container, "Connection test"));
    expect(check).toHaveBeenCalled();

    // The reader edits the address while the test is running.
    fireEvent.change(container.querySelector("#sdl-dl-url") as Element, {
      target: { value: "http://other:8080" },
    });
    finish({ state: "ok", version: "v5.2.0" });
    await waitFor(() =>
      expect(button(container, "Connection test").disabled).toBe(false)
    );

    // The answer belongs to the old address: the new one is untested.
    expect(button(container, "Save").disabled).toBe(true);
    expect(container.querySelector(".badge")?.textContent).toBe("Not tested");
    expect(settingsApi.setAutoArmed).toHaveBeenCalledWith(
      "qbittorrentAutoCheck",
      true,
      "17byjnq"
    );
  });

  it("has no authentication choice for Transmission", async () => {
    check.mockResolvedValue({ state: "ok" });
    const container = mount(TRANSMISSION, "transmission");
    expect(container.querySelector("#sdl-dl-auth")).toBeNull();
    await testAndWait(container);
    expect(button(container, "Save").disabled).toBe(false);
    expect(container.querySelector("#sdl-dl-user")).not.toBeNull();
  });
});
