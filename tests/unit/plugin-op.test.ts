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
});

describe("serverText", () => {
  it("shares one success line across services", () => {
    expect(
      serverText({
        code: "common.ready",
        params: { host: "qb:8080", product: "qBittorrent", version: "v5.3.0" },
      })
    ).toBe("qBittorrent v5.3.0 (qb:8080)");
    expect(
      serverText({
        code: "common.titled",
        params: { host: "j:9117", title: "J" },
      })
    ).toBe("J (j:9117)");
  });

  it("joins several parts with a middle dot", () => {
    expect(
      serverText([
        { code: "common.unreachable", params: { host: "jackett:9117" } },
        { code: "common.keyRejected", params: { status: 401 } },
      ])
    ).toBe("Cannot reach jackett:9117 · HTTP 401: API key rejected");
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
      code: "qbittorrent.addFailed",
      params: { status: 500, detail: "boom" },
    });
    expect(pluginErrorMessage(new Error(code))).toBe(
      "HTTP 500: qBittorrent rejected the torrent: boom"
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

  it("prefixes an exit-status failure", () => {
    expect(pluginErrorMessage("exit status 2")).toBe(
      "Plugin backend exited with an error：exit status 2"
    );
  });
});
