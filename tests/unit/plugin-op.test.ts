import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const callGQL = vi.fn();
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => callGQL(...args),
}));

import {
  isMissingPython,
  pluginErrorMessage,
  runPluginOp,
  serverText,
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

  it("sends no language: the backend answers with codes", async () => {
    callGQL.mockResolvedValue({ runPluginOperation: null });
    setLocale("zh-CN");
    await runPluginOp({ mode: "search", query: "SSIS-001" });
    const args = callGQL.mock.calls[0]?.[1] as { a: Record<string, unknown> };
    expect(args.a).toEqual({ mode: "search", query: "SSIS-001" });
  });
});

describe("isMissingPython", () => {
  it("recognises the shell fallback Stash reaches for", () => {
    expect(
      isMissingPython(
        new Error("fork/exec /usr/bin/python: no such file or directory")
      )
    ).toBe(true);
  });

  it("recognises the resolver's own error", () => {
    expect(
      isMissingPython(
        new Error(
          'python executable not in PATH: exec: "python": executable file not found in $PATH'
        )
      )
    ).toBe(true);
  });

  it("leaves other failures alone", () => {
    expect(isMissingPython(new Error("BoxError: timeout"))).toBe(false);
  });

  it("turns the failure into the catalog's sentence", () => {
    expect(
      pluginErrorMessage(
        new Error("fork/exec /usr/bin/python: no such file or directory")
      )
    ).toContain("Plugin backend did not start");
  });
});

describe("serverText", () => {
  it("translates a message code with its params", () => {
    expect(
      serverText({
        code: "qb.ready",
        params: { host: "qb:8080", version: "v5.3.0" },
      })
    ).toBe("qb:8080 · qBittorrent v5.3.0");
  });

  it("joins several parts with a middle dot", () => {
    expect(
      serverText([
        { code: "common.unreachable", params: { host: "jackett:9117" } },
        { code: "jackett.reachable", params: { host: "jackett:9117" } },
      ])
    ).toBe("Can't reach jackett:9117 · jackett:9117 reachable");
  });

  it("shows a third-party body as-is", () => {
    expect(serverText("Invalid API key")).toBe("Invalid API key");
  });

  it("falls back to the code when the catalog does not know it", () => {
    expect(serverText({ code: "nope.unknown" })).toBe("nope.unknown");
  });
});

describe("pluginErrorMessage", () => {
  it("takes the first message out of GraphQL's JSON array", () => {
    const raw = JSON.stringify([{ message: "something broke" }]);
    expect(pluginErrorMessage(new Error(raw))).toBe("something broke");
  });

  it("translates a message object from the backend", () => {
    const code = JSON.stringify({ code: "search.noQuery" });
    const raw = JSON.stringify([{ message: code }]);
    expect(pluginErrorMessage(new Error(raw))).toBe(
      "No search query provided."
    );
  });

  it("fills in the parameters of a backend error", () => {
    const code = JSON.stringify({
      code: "qb.addFailed",
      params: { status: 500, detail: "boom" },
    });
    expect(pluginErrorMessage(new Error(code))).toBe(
      "qBittorrent rejected the torrent (HTTP 500): boom"
    );
  });

  it("passes a plain sentence through", () => {
    expect(pluginErrorMessage(new Error("plain"))).toBe("plain");
    expect(pluginErrorMessage("text")).toBe("text");
  });

  it("keeps an unexpected Python failure readable", () => {
    expect(pluginErrorMessage(new Error("ValueError: nope"))).toBe(
      "ValueError: nope"
    );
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
