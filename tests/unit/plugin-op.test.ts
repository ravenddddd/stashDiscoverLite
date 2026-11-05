import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const callGQL = vi.fn();
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => callGQL(...args),
}));

import {
  pluginErrorMessage,
  runLocalizedOp,
  runPluginOp,
} from "@/api/plugin-op";

beforeEach(() => {
  vi.clearAllMocks();
  setLocale("");
});

afterEach(() => setLocale(""));

describe("runPluginOp", () => {
  it("returns the operation's output", async () => {
    callGQL.mockResolvedValue({ runPluginOperation: { ok: true } });
    await expect(runPluginOp({ mode: "test" })).resolves.toEqual({ ok: true });
    expect(callGQL).toHaveBeenCalledWith(
      expect.stringContaining("runPluginOperation"),
      { id: expect.any(String), a: { mode: "test" } }
    );
  });
});

describe("runLocalizedOp", () => {
  it("carries the interface language", async () => {
    callGQL.mockResolvedValue({ runPluginOperation: null });
    await runLocalizedOp({ mode: "search", query: "SSIS-001" });
    const args = callGQL.mock.calls[0]?.[1] as { a: Record<string, unknown> };
    expect(args.a).toEqual({ mode: "search", query: "SSIS-001", lang: "en" });

    setLocale("zh-Hans");
    await runLocalizedOp({ mode: "search" });
    const zhArgs = callGQL.mock.calls[1]?.[1] as {
      a: Record<string, unknown>;
    };
    expect(zhArgs.a.lang).toBe("zh");
  });
});

describe("pluginErrorMessage", () => {
  it("takes the first message out of GraphQL's JSON array", () => {
    const raw = JSON.stringify([{ message: "something broke" }]);
    expect(pluginErrorMessage(new Error(raw))).toBe("something broke");
  });

  it("passes a plain sentence through", () => {
    expect(pluginErrorMessage(new Error("plain"))).toBe("plain");
    expect(pluginErrorMessage("text")).toBe("text");
  });

  it("explains a missing Python runtime", () => {
    expect(
      pluginErrorMessage(
        'error running plugin: exec: "python": executable file not found in $PATH'
      )
    ).toContain("python3");
  });

  it("prefixes an exit-status failure with where to look", () => {
    expect(pluginErrorMessage("exit status 2")).toContain("stderr");
  });
});
