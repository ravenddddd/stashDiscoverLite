/**
 * The subscribed feed's refresh: one forced `Sync` pass, or a plain "nothing
 * subscribed" answer before any task is queued.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  runPluginTask: vi.fn(),
  syncStatus: vi.fn(),
  waitPluginTask: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/api/tasks", () => ({
  runPluginTask: (...args: unknown[]) => api.runPluginTask(...args),
  syncStatus: (...args: unknown[]) => api.syncStatus(...args),
  waitPluginTask: (...args: unknown[]) => api.waitPluginTask(...args),
}));
vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => api.toast(...args),
}));
vi.mock("@/lib/i18n", () => ({
  t: (key: string) => key,
}));

import { refreshSubscriptions } from "@/features/scenes/sync-source";

const ENDPOINT = "https://a.test/graphql";

function status(keys: string[], failedKeys: string[] = []): unknown {
  return {
    due: false,
    at: 0,
    age_ms: null,
    keys,
    failed_keys: failedKeys,
    summary: {},
  };
}

beforeEach(() => {
  api.runPluginTask.mockReset();
  api.syncStatus.mockReset();
  api.waitPluginTask.mockReset();
  api.toast.mockReset();
});

describe("refreshSubscriptions", () => {
  it("says nothing is subscribed instead of queueing a pass", async () => {
    api.syncStatus.mockResolvedValue(status(["recent:other.test:performer"]));

    const ran = await refreshSubscriptions(ENDPOINT);

    expect(ran).toBe(false);
    expect(api.runPluginTask).not.toHaveBeenCalled();
    expect(api.toast).toHaveBeenCalledWith("sdl.scenes.sync.empty");
  });

  it("forces a pass for one source and waits for it", async () => {
    api.syncStatus.mockResolvedValue(status([`recent:${ENDPOINT}:performer`]));
    api.runPluginTask.mockResolvedValue("job-1");
    api.waitPluginTask.mockResolvedValue({ outcome: "finished", error: "" });

    const ran = await refreshSubscriptions("HTTPS://A.TEST/graphql");

    // The group keys are lowercased; the endpoint goes through unchanged.
    expect(api.runPluginTask).toHaveBeenCalledWith("Sync", {
      force: true,
      endpoint: "HTTPS://A.TEST/graphql",
    });
    expect(ran).toBe(true);
    expect(api.toast).toHaveBeenLastCalledWith("sdl.scenes.sync.done");
  });

  it("retries a source whose groups have only failed", async () => {
    api.syncStatus.mockResolvedValue(
      status([], [`failed:${ENDPOINT}:performer`])
    );
    api.runPluginTask.mockResolvedValue("job-4");
    api.waitPluginTask.mockResolvedValue({ outcome: "finished", error: "" });

    const ran = await refreshSubscriptions(ENDPOINT);

    expect(ran).toBe(true);
    expect(api.runPluginTask).toHaveBeenCalled();
  });

  it("says how many groups stayed failed", async () => {
    api.syncStatus
      .mockResolvedValueOnce(status([`recent:${ENDPOINT}:performer`]))
      .mockResolvedValueOnce(
        status(
          [`recent:${ENDPOINT}:performer`],
          [`failed:${ENDPOINT}:performer`]
        )
      );
    api.runPluginTask.mockResolvedValue("job-5");
    api.waitPluginTask.mockResolvedValue({ outcome: "finished", error: "" });

    await refreshSubscriptions(ENDPOINT);

    expect(api.toast).toHaveBeenLastCalledWith("sdl.scenes.sync.doneFailed");
  });

  it("does not blame a source for failures it already had", async () => {
    const failedKey = `failed:${ENDPOINT}:performer`;
    api.syncStatus
      .mockResolvedValueOnce(status([], [failedKey]))
      .mockResolvedValueOnce(status([], [failedKey]));
    api.runPluginTask.mockResolvedValue("job-6");
    api.waitPluginTask.mockResolvedValue({ outcome: "finished", error: "" });

    await refreshSubscriptions(ENDPOINT);

    expect(api.toast).toHaveBeenLastCalledWith("sdl.scenes.sync.done");
  });

  it("omits the endpoint for every source", async () => {
    api.syncStatus.mockResolvedValue(status(["recent:x.test:performer"]));
    api.runPluginTask.mockResolvedValue("job-2");
    api.waitPluginTask.mockResolvedValue({ outcome: "finished", error: "" });

    await refreshSubscriptions(null);

    expect(api.runPluginTask).toHaveBeenCalledWith("Sync", { force: true });
  });

  it("reports a failed pass and reports it as not refreshed", async () => {
    api.syncStatus.mockResolvedValue(status([`recent:${ENDPOINT}:tag`]));
    api.runPluginTask.mockResolvedValue("job-3");
    api.waitPluginTask.mockResolvedValue({
      outcome: "failed",
      error: "source down",
    });

    const ran = await refreshSubscriptions(ENDPOINT);

    expect(ran).toBe(false);
    const calls = api.toast.mock.calls;
    const [message, options] = calls[calls.length - 1] ?? [];
    expect(String(message)).toContain("sdl.general.failed");
    expect(options).toEqual({ variant: "danger" });
  });
});
