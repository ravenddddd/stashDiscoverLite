// @vitest-environment jsdom
/**
 * The repaint a decision owes the list behind the dialog.
 *
 * The decisions module is shared by every surface; the tab listens for its
 * repaint through the callback the plugin installs, so the marks made while
 * the dialog was open land once, after it closes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const decisions = vi.hoisted(() => ({
  kind: null as "hidden" | "wanted" | null,
  surface: "tab" as "page" | "tab",
  sequence: 1,
  set: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
  clear: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
  repaint: vi.fn(),
}));

vi.mock("@/stores/decisions", () => ({
  decisionKindOf: () => decisions.kind,
  setDecision: (...args: unknown[]) => decisions.set(...args),
  clearDecision: (...args: unknown[]) => decisions.clear(...args),
}));

vi.mock("@/features/dialog/controller", () => ({
  closeSceneDialog: vi.fn(),
  dialogNavStep: vi.fn(() => true),
  dialogDecisionSurface: () => decisions.surface,
  dialogSequence: () => decisions.sequence,
}));

vi.mock("@/config/modal-behavior", () => ({
  afterDecision: () => "stay",
}));

import { closeSceneDialog, dialogNavStep } from "@/features/dialog/controller";
import {
  flushPendingDecisionRepaint,
  setTabDecisionRepaint,
  toggleHideScene,
} from "@/features/dialog/decisions";
import { DECISION_REPAINT_EVENT } from "@/lib/events";

const item = { endpoint: "https://box.test/graphql", scene: { id: "s1" } };
const listeners: Array<() => void> = [];

function collectDecisionEvents(): ReturnType<typeof vi.fn> {
  const heard = vi.fn();
  const handler = () => heard();
  window.addEventListener(DECISION_REPAINT_EVENT, handler);
  listeners.push(() =>
    window.removeEventListener(DECISION_REPAINT_EVENT, handler)
  );
  return heard;
}

/** Two microtask turns: the write's promise, then its `.then`. */
async function settleDecision(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

afterEach(() => {
  for (const stop of listeners.splice(0)) stop();
});

beforeEach(() => {
  vi.clearAllMocks();
  decisions.kind = null;
  decisions.surface = "tab";
  decisions.sequence = 1;
  setTabDecisionRepaint(decisions.repaint);
});

describe("a decision made in the dialog", () => {
  it("repaints the tab once, when the dialog's decisions are flushed", async () => {
    toggleHideScene(item);
    await settleDecision();

    expect(decisions.set).toHaveBeenCalledWith(
      "hidden",
      "https://box.test/graphql",
      "s1"
    );
    // The marks wait for the close: no repaint per click.
    expect(decisions.repaint).not.toHaveBeenCalled();

    flushPendingDecisionRepaint();
    expect(decisions.repaint).toHaveBeenCalledTimes(1);
  });

  it("repaints the Discover page, not the tab, for a page-opened dialog", async () => {
    decisions.surface = "page";
    const heard = collectDecisionEvents();

    toggleHideScene(item);
    await settleDecision();

    expect(decisions.repaint).not.toHaveBeenCalled();
    flushPendingDecisionRepaint();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(decisions.repaint).not.toHaveBeenCalled();
  });

  it("flushes a decision that lands after the dialog moved on", async () => {
    decisions.surface = "page";
    const heard = collectDecisionEvents();

    toggleHideScene(item);
    // The reader closed (or stepped) before the write resolved.
    decisions.sequence = 2;
    await settleDecision();

    // The list still owes the repaint, but the new dialog is not this
    // decision's to close or advance.
    expect(heard).toHaveBeenCalledTimes(1);
    expect(closeSceneDialog).not.toHaveBeenCalled();
    expect(dialogNavStep).not.toHaveBeenCalled();
  });
});
