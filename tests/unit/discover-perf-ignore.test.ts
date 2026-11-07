// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { perfIgnoreButton } from "@/discover/views/perf-ignore";

const ignorePerformer = vi.fn();
const remove = vi.fn();
const toast = vi.fn();
let confirm: (() => void) | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  setLocale("");
  ignorePerformer.mockReturnValue({ ok: true, key: "k1" });
  confirm = null;
  (window as unknown as { SDR?: unknown }).SDR = {
    banButton: (options: { onConfirm: () => void; label: string }) => {
      confirm = options.onConfirm;
      const button = document.createElement("button");
      button.textContent = options.label;
      return button;
    },
    dpIgnore: { ignorePerformer, remove },
    toast,
  };
});

const performer = { stashId: "p1", name: "A" };

describe("perfIgnoreButton", () => {
  it("ignores the performer and announces it", () => {
    const after = vi.fn();
    const button = perfIgnoreButton(
      "https://javstash.org/graphql",
      performer,
      after
    );
    expect(button?.textContent).toBe("Ignore");

    confirm?.();
    expect(ignorePerformer).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "https://javstash.org/graphql",
        stashId: "p1",
      })
    );
    expect(toast).toHaveBeenCalledWith(
      "Ignored: A",
      expect.objectContaining({ actionText: "Undo" })
    );
    expect(after).toHaveBeenCalled();
  });

  it("offers an undo that removes the record", () => {
    perfIgnoreButton("https://javstash.org/graphql", performer);
    confirm?.();
    const options = toast.mock.calls[0]?.[1] as { onAction: () => void };
    options.onAction();
    expect(remove).toHaveBeenCalledWith("performers", "k1");
  });

  it("speaks up when the write fails", () => {
    ignorePerformer.mockReturnValue({ ok: false });
    const after = vi.fn();
    perfIgnoreButton("https://javstash.org/graphql", performer, after);
    confirm?.();
    expect(toast).toHaveBeenCalledWith(
      "Ignore failed: storage rejected the write",
      expect.objectContaining({ duration: 6000 })
    );
    expect(after).not.toHaveBeenCalled();
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    const button = perfIgnoreButton("https://javstash.org/graphql", performer);
    expect(button?.textContent).toBe("忽略");
  });
});
