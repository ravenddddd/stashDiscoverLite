// @vitest-environment jsdom
/**
 * The repaint a decision owes the lists behind the dialog.
 *
 * The decisions module is shared by every surface; each list subscribes to the
 * same repaint signal, so the marks made while the dialog was open land once,
 * after it closes.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const decisions = vi.hoisted(() => ({
  kind: null as "hidden" | "wanted" | null,
  sequence: 1,
  set: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
  clear: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
  reload: vi.fn(async () => undefined),
  requestRepaint: vi.fn(),
}));

vi.mock("@/stores/decisions", () => ({
  decisionKindOf: () => decisions.kind,
  setDecision: (...args: unknown[]) => decisions.set(...args),
  clearDecision: (...args: unknown[]) => decisions.clear(...args),
  reloadDecisions: () => decisions.reload(),
}));

vi.mock("@/stores/decision-repaint", () => ({
  requestDecisionRepaint: () => decisions.requestRepaint(),
}));

vi.mock("@/features/dialog/controller", () => ({
  closeSceneDialog: vi.fn(),
  dialogNavStep: vi.fn(() => true),
  dialogSequence: () => decisions.sequence,
}));

vi.mock("@/config/modal-behavior", () => ({
  afterDecision: () => "stay",
}));

import { closeSceneDialog, dialogNavStep } from "@/features/dialog/controller";
import {
  flushPendingDecisionRepaint,
  toggleHideScene,
} from "@/features/dialog/decisions";

const item = { endpoint: "https://box.test/graphql", scene: { id: "s1" } };

/** Two microtask turns: the write's promise, then its `.then`. */
async function settleDecision(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.clearAllMocks();
  decisions.kind = null;
  decisions.sequence = 1;
});

describe("a decision made in the dialog", () => {
  it("repaints once, when the dialog's decisions are flushed", async () => {
    toggleHideScene(item);
    await settleDecision();

    expect(decisions.set).toHaveBeenCalledWith(
      "hidden",
      "https://box.test/graphql",
      "s1"
    );
    // The marks wait for the close: no repaint per click.
    expect(decisions.requestRepaint).not.toHaveBeenCalled();

    flushPendingDecisionRepaint();
    expect(decisions.reload).toHaveBeenCalledTimes(1);
    expect(decisions.requestRepaint).toHaveBeenCalledTimes(1);
  });

  it("does not repaint when no decision was made", () => {
    flushPendingDecisionRepaint();
    expect(decisions.reload).not.toHaveBeenCalled();
    expect(decisions.requestRepaint).not.toHaveBeenCalled();
  });

  it("flushes a decision that lands after the dialog moved on", async () => {
    toggleHideScene(item);
    // The reader closed (or stepped) before the write resolved.
    decisions.sequence = 2;
    await settleDecision();

    // The list still owes the repaint, but the new dialog is not this
    // decision's to close or advance.
    expect(decisions.reload).toHaveBeenCalledTimes(1);
    expect(decisions.requestRepaint).toHaveBeenCalledTimes(1);
    expect(closeSceneDialog).not.toHaveBeenCalled();
    expect(dialogNavStep).not.toHaveBeenCalled();
  });
});
