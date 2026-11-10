// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "@/lib/dom";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("copyText", () => {
  it("copies through a temporary textarea", async () => {
    const execCommand = vi.fn().mockReturnValue(true);
    document.execCommand = execCommand;

    await expect(copyText("magnet:?xt=urn:btih:x")).resolves.toBeUndefined();
    expect(execCommand).toHaveBeenCalledWith("copy");
    // The temporary textarea is gone again.
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("rejects when the browser refused to copy", async () => {
    document.execCommand = vi.fn().mockReturnValue(false);
    await expect(copyText("hello")).rejects.toThrow("copy failed");
  });

  it("treats null as an empty string", async () => {
    let copied: string | null = null;
    document.execCommand = vi.fn(() => {
      copied = document.querySelector("textarea")?.value ?? null;
      return true;
    });

    await copyText(null);
    expect(copied).toBe("");
  });

  it("puts the focus back where it was", async () => {
    // The reason for the library over a hand-rolled fallback: the temporary
    // textarea takes the focus, and the button that was pressed has to get it
    // back for the dialog to keep responding to the keyboard.
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();
    document.execCommand = vi.fn().mockReturnValue(true);

    await copyText("hello");
    expect(document.activeElement).toBe(button);
  });
});
