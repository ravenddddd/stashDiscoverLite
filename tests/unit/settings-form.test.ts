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
}));

vi.mock("@/config/plugin-settings", () => ({
  pluginSettingsSnapshot: () => io.snapshot,
  subscribePluginSettings: () => () => undefined,
  readPluginSettings: () => Promise.resolve(io.snapshot),
  writePluginSettings: (patch: Record<string, unknown>) =>
    io.write(patch) as Promise<void>,
  writePluginSetting: (key: string, value: unknown) =>
    io.write({ [key]: value }) as Promise<void>,
}));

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
  io.write.mockReset();
  io.write.mockImplementation(() => new Promise(() => undefined));
  renderTree(React.createElement(Probe));
});

afterEach(cleanup);

describe("useSettingsForm", () => {
  it("shows a saved value before the write answers", () => {
    act(() => {
      latest.save("includeUpcoming", true);
    });
    expect(latest.settings.includeUpcoming).toBe(true);
  });

  it("a second click reads the first click's value", () => {
    act(() => {
      latest.save("includeUpcoming", true);
    });
    act(() => {
      // The page would compute this from the rendered settings.
      latest.save("includeUpcoming", !latest.settings.includeUpcoming);
    });
    expect(io.write).toHaveBeenCalledTimes(2);
    expect(io.write).toHaveBeenNthCalledWith(1, { includeUpcoming: true });
    expect(io.write).toHaveBeenNthCalledWith(2, { includeUpcoming: false });
    expect(latest.settings.includeUpcoming).toBe(false);
  });

  it("puts the stored value back when the write fails", async () => {
    io.write.mockRejectedValueOnce(new Error("busy"));
    await act(async () => {
      latest.save("includeUpcoming", true);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(latest.settings.includeUpcoming).toBeUndefined();
    expect(latest.note).not.toBe("");
  });
});
