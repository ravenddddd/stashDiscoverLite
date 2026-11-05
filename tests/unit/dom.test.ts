// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "../../src/lib/dom";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("copyText", () => {
  it("uses the clipboard API when it exists", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    await copyText("magnet:?xt=urn:btih:x");
    expect(writeText).toHaveBeenCalledWith("magnet:?xt=urn:btih:x");
  });

  it("falls back to a textarea when the API is missing", async () => {
    vi.stubGlobal("navigator", {});
    const execCommand = vi.fn().mockReturnValue(true);
    document.execCommand = execCommand;

    await expect(copyText("hello")).resolves.toBeUndefined();
    expect(execCommand).toHaveBeenCalledWith("copy");
    // The temporary textarea is gone again.
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("rejects when neither path can copy", async () => {
    vi.stubGlobal("navigator", {});
    document.execCommand = vi.fn().mockReturnValue(false);

    await expect(copyText("hello")).rejects.toThrow("copy failed");
  });

  it("treats null as an empty string", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    await copyText(null);
    expect(writeText).toHaveBeenCalledWith("");
  });
});
