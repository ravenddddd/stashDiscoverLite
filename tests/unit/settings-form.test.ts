// @vitest-environment jsdom
/**
 * The settings form's optimistic saves: a switch answers on the click, and a
 * fast second click reads the first click's value rather than the stored one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";

const io = vi.hoisted(() => ({
  snapshot: {} as Record<string, unknown>,
  write: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/config/plugin-settings", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/config/plugin-settings")>();
  return {
    ...actual,
    readPluginSettings: () => Promise.resolve(io.snapshot),
    writePluginSettings: (patch: Record<string, unknown>) =>
      io.write(patch) as Promise<void>,
    writePluginSetting: (key: string, value: unknown) =>
      io.write({ [key]: value }) as Promise<void>,
  };
});

vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => io.toast(...args),
}));

import { usePluginSettingsStore } from "@/config/plugin-settings";
import {
  type SettingsForm,
  useSettingsForm,
} from "@/features/settings/sections/form";

let latest: SettingsForm;

function Probe(): unknown {
  latest = useSettingsForm();
  return null;
}

beforeEach(() => {
  installReactDom();
  io.snapshot = {};
  usePluginSettingsStore.setState({ settings: io.snapshot });
  io.write.mockReset();
  io.write.mockImplementation(() => new Promise(() => undefined));
  io.toast.mockReset();
  renderTree(React.createElement(Probe));
});

afterEach(cleanup);

describe("useSettingsForm", () => {
  it("shows a saved value before the write answers", () => {
    act(() => {
      latest.save("autoScan", true);
    });
    expect(latest.settings.autoScan).toBe(true);
  });

  it("a second click reads the first click's value", () => {
    act(() => {
      latest.save("autoScan", true);
    });
    act(() => {
      // The page would compute this from the rendered settings.
      latest.save("autoScan", !latest.settings.autoScan);
    });
    expect(io.write).toHaveBeenCalledTimes(2);
    expect(io.write).toHaveBeenNthCalledWith(1, { autoScan: true });
    expect(io.write).toHaveBeenNthCalledWith(2, { autoScan: false });
    expect(latest.settings.autoScan).toBe(false);
  });

  it("puts the stored value back and says so when the write fails", async () => {
    io.write.mockRejectedValueOnce(new Error("busy"));
    await act(async () => {
      latest.save("autoScan", true);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(latest.settings.autoScan).toBeUndefined();
    expect(io.toast).toHaveBeenCalledWith(expect.any(String), {
      variant: "danger",
    });
  });
});
