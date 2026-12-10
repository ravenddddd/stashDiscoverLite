// @vitest-environment jsdom
/**
 * The repaint a decision owes the list behind the dialog.
 *
 * The decisions module is shared by every surface; the tab listens for its
 * repaint through the callback the plugin installs, so the marks made while
 * the dialog was open land once, after it closes.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const decisions = vi.hoisted(() => ({
  kind: null as "ignored" | "wanted" | null,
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
  dialogNavStep: () => true,
}));

vi.mock("@/config/modal-behavior", () => ({
  afterDecision: () => "stay",
}));

import {
  flushPendingDecisionRepaint,
  setTabDecisionRepaint,
  toggleIgnoreScene,
} from "@/features/dialog/decisions";

const item = { endpoint: "https://box.test/graphql", scene: { id: "s1" } };

beforeEach(() => {
  vi.clearAllMocks();
  decisions.kind = null;
  setTabDecisionRepaint(decisions.repaint);
});

describe("a decision made in the dialog", () => {
  it("repaints the tab once, when the dialog's decisions are flushed", async () => {
    toggleIgnoreScene(item);
    await Promise.resolve();
    await Promise.resolve();

    expect(decisions.set).toHaveBeenCalledWith(
      "ignored",
      "https://box.test/graphql",
      "s1"
    );
    // The marks wait for the close: no repaint per click.
    expect(decisions.repaint).not.toHaveBeenCalled();

    flushPendingDecisionRepaint();
    expect(decisions.repaint).toHaveBeenCalledTimes(1);
  });
});
