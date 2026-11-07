// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { PerfIgnoreButton } from "@/discover/views/perf-ignore";

const ignorePerformer = vi.fn();
const remove = vi.fn();
const toast = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  setLocale("");
  ignorePerformer.mockReturnValue({ ok: true, key: "k1" });
  (window as unknown as { SDR?: unknown }).SDR = {
    dpIgnore: { ignorePerformer, remove },
    toast,
  };
});

afterEach(() => {
  cleanup();
});

/** The button asks for a second click; both happen through the DOM. */
function armAndConfirm(container: HTMLElement): void {
  const button = container.querySelector("button") as HTMLButtonElement;
  fireEvent.click(button);
  fireEvent.click(button);
}

const performer = { stashId: "p1", name: "A" };

describe("PerfIgnoreButton", () => {
  function mount(after?: () => void): HTMLElement {
    return render(
      React.createElement(PerfIgnoreButton, {
        endpoint: "https://javstash.org/graphql",
        performer,
        after,
      })
    ).container;
  }

  it("ignores the performer and announces it", () => {
    const after = vi.fn();
    const button = mount(after);
    expect(button.textContent).toBe("Ignore");
    armAndConfirm(button);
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
    armAndConfirm(mount());
    const options = toast.mock.calls[0]?.[1] as { onAction: () => void };
    options.onAction();
    expect(remove).toHaveBeenCalledWith("performers", "k1");
  });

  it("speaks up when the write fails", () => {
    ignorePerformer.mockReturnValue({ ok: false });
    const after = vi.fn();
    armAndConfirm(mount(after));
    expect(toast).toHaveBeenCalledWith(
      "Ignore failed: storage rejected the write",
      expect.objectContaining({ duration: 6000 })
    );
    expect(after).not.toHaveBeenCalled();
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(mount().textContent).toBe("忽略");
  });
});
