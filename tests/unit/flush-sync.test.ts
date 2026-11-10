// @vitest-environment jsdom
/**
 * `flushSyncWork`: run an update, and let React commit it first when the host
 * has react-dom's `flushSync`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { flushSyncWork } from "@/ui/react";

type StubWindow = Window & { PluginApi?: Record<string, unknown> };

function setFlush(value: unknown): void {
  const target = window as StubWindow;
  target.PluginApi = { ...(target.PluginApi ?? {}), ReactDOM: value };
}

afterEach(() => {
  const target = window as StubWindow;
  if (target.PluginApi) delete target.PluginApi.ReactDOM;
});

describe("flushSyncWork", () => {
  it("runs the update through react-dom's flushSync", () => {
    const flush = vi.fn((update: () => void) => update());
    setFlush({ flushSync: flush });

    const update = vi.fn();
    flushSyncWork(update);

    expect(flush).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("runs the update on a host whose react-dom has no flushSync", () => {
    setFlush({ createPortal: vi.fn() });

    const update = vi.fn();
    flushSyncWork(update);

    expect(update).toHaveBeenCalledTimes(1);
  });

  it("runs the update when the plugin API is not there at all", () => {
    const target = window as StubWindow;
    const saved = target.PluginApi;
    target.PluginApi = undefined;

    const update = vi.fn();
    flushSyncWork(update);

    target.PluginApi = saved;
    expect(update).toHaveBeenCalledTimes(1);
  });
});
