// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { setLocale } from "@/lib/i18n";
import { setDiscoverBridge } from "@/stores/discover-bridge";

const check = vi.hoisted(() => vi.fn());
vi.mock("@/api/indexers", () => ({ indexerCheck: check }));
const toast = vi.hoisted(() => vi.fn());
const settingsApi = vi.hoisted(() => ({
  setAutoArmed: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));
vi.mock("@/features/settings/sources/auto-check", async () => {
  const actual = await vi.importActual<
    typeof import("@/features/settings/sources/auto-check")
  >("@/features/settings/sources/auto-check");
  return { ...actual, setAutoArmed: settingsApi.setAutoArmed };
});

import { IndexerDialog } from "@/features/settings/providers/indexer-dialog";

const JACKETT = {
  jackettUrl: "http://jackett:9117",
  jackettApiKey: "key",
};

function mount(
  settings: Record<string, unknown>,
  kind: string,
  onSave = vi.fn()
): HTMLElement {
  return render(
    React.createElement(IndexerDialog, {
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

beforeEach(() => {
  check.mockReset();
  settingsApi.setAutoArmed.mockReset();
  settingsApi.setAutoArmed.mockResolvedValue(undefined);
  toast.mockReset();
  installReactDom();
  setLocale("");
  setDiscoverBridge({
    boxes: () => [],
    setBoxes: () => undefined,
    reload: () => undefined,
    toast,
  });
});

afterEach(cleanup);

describe("the indexer dialog", () => {
  it("does not test on its own and gates Save on a passing test", async () => {
    check.mockResolvedValue({ state: "ok" });
    const onSave = vi.fn();
    const container = mount(JACKETT, "jackett", onSave);
    expect(check).not.toHaveBeenCalled();
    expect(button(container, "Save").disabled).toBe(true);

    fireEvent.click(button(container, "Connection test"));
    await waitFor(() => expect(check).toHaveBeenCalled());
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
    expect(settingsApi.setAutoArmed).toHaveBeenCalledWith(
      "jackettAutoCheck",
      true,
      expect.any(String)
    );

    fireEvent.click(button(container, "Save"));
    expect(onSave).toHaveBeenCalledWith({
      jackettUrl: "http://jackett:9117",
      jackettApiKey: "key",
    });
  });

  it("opens on the row's connected state without testing", () => {
    const container = render(
      React.createElement(IndexerDialog, {
        settings: JACKETT,
        kind: "jackett",
        known: { state: "ok" },
        onClose: () => undefined,
        onSave: () => undefined,
      })
    ).container;
    expect(check).not.toHaveBeenCalled();
    expect(button(container, "Save").disabled).toBe(false);
    expect(container.querySelector(".badge")?.textContent).toBe("Connected");
  });

  it("invalidates the answer when a field changes", async () => {
    check.mockResolvedValue({ state: "ok" });
    const container = mount(JACKETT, "jackett");
    fireEvent.click(button(container, "Connection test"));
    await waitFor(() => expect(button(container, "Save").disabled).toBe(false));
    fireEvent.change(container.querySelector("#sdl-idx-url") as Element, {
      target: { value: "http://other:9117" },
    });
    expect(button(container, "Save").disabled).toBe(true);
  });

  it("binds the answer to the values it tested", async () => {
    let finish!: (value: unknown) => void;
    check.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const container = mount(JACKETT, "jackett");
    fireEvent.click(button(container, "Connection test"));
    expect(check).toHaveBeenCalled();

    // The reader edits the address while the test is running.
    fireEvent.change(container.querySelector("#sdl-idx-url") as Element, {
      target: { value: "http://other:9117" },
    });
    finish({ state: "ok" });
    await waitFor(() =>
      expect(button(container, "Connection test").disabled).toBe(false)
    );

    // The answer belongs to the old address: the new one is untested.
    expect(button(container, "Save").disabled).toBe(true);
    expect(container.querySelector(".badge")?.textContent).toBe("Not tested");
    // The fingerprint of the address that was tested, not the edited one.
    expect(settingsApi.setAutoArmed).toHaveBeenCalledWith(
      "jackettAutoCheck",
      true,
      "1vxq05c"
    );
  });

  it("keeps Save disabled when the test fails", async () => {
    check.mockResolvedValue({
      state: "fail",
      detail: { code: "common.unreachable", params: { host: "jackett:9117" } },
    });
    const container = mount(JACKETT, "jackett");
    fireEvent.click(button(container, "Connection test"));
    await waitFor(() => expect(check).toHaveBeenCalled());
    await waitFor(() =>
      expect(button(container, "Connection test").disabled).toBe(false)
    );
    expect(button(container, "Save").disabled).toBe(true);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0]?.[1]).toEqual({ variant: "danger" });
  });
});
