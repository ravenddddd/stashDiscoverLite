/**
 * The two decision marks on a scene, and the repaint they owe the list behind
 * the dialog.
 *
 * The dialog's buttons, the keyboard shortcuts and the card menus all write
 * through here, so a decision is one row on the server (`decisions.set`),
 * keyed by the source and the scene, and the UI's copy updates first so the
 * card hides on the click. The repaint waits for the dialog to close, so a run
 * of "next" clicks ends with one refresh rather than one per scene.
 */
import type { DecisionKind } from "@/api/decisions";
import { pluginErrorMessage } from "@/api/plugin-op";
import { afterDecision } from "@/config/modal-behavior";
import { t } from "@/lib/i18n";
import {
  closeSceneDialog,
  dialogDecisionSurface,
  dialogNavStep,
  dialogSequence,
} from "./controller";
import { DECISION_EVENT, DECISION_REPAINT_EVENT } from "@/lib/events";
import { clearDecision, decisionKindOf, setDecision } from "@/stores/decisions";
import { toast } from "@/ui/toast";

/**
 * Either the tab's catalog item or the scene dialog's item. Both carry the
 * source on the item and the id on the scene.
 */
type SceneLike = {
  endpoint?: unknown;
  box?: unknown;
  scene?: unknown;
};

function endpointOf(item: SceneLike): string {
  const box = item.box as { endpoint?: unknown } | undefined;
  return String(item.endpoint ?? box?.endpoint ?? "");
}

function sceneFields(item: SceneLike): {
  id: string;
  title?: string;
  code?: string;
} {
  const scene = (item.scene ?? {}) as {
    id?: string | number;
    title?: string | null;
    code?: string | null;
  };
  return {
    id: String(scene.id ?? ""),
    title: scene.title ?? undefined,
    code: scene.code ?? undefined,
  };
}

/** Fire the event the Discover page listens to (it repaints on it). */
function announce(): void {
  try {
    window.dispatchEvent(new CustomEvent(DECISION_REPAINT_EVENT));
  } catch {
    /* a missing CustomEvent support is not worth failing the hide */
  }
}

/**
 * Fire the event the dialog's action buttons listen to.
 *
 * A shortcut writes a decision without going through those buttons, whose
 * own state was seeded at mount; this is how they re-read the truth (the
 * store, in the controller) instead of showing the previous scene's mark.
 */
function announceDecision(): void {
  try {
    window.dispatchEvent(new CustomEvent(DECISION_EVENT));
  } catch {
    /* the row keeps its last reading */
  }
}

/**
 * Which list behind the dialog still needs a repaint for the decisions made
 * while it was open — and null when there is nothing to do.
 *
 * The store is updated on the click; the paint waits for the dialog to close,
 * so the cards do not flash under it once per decision, and a run of "next"
 * clicks ends with one refresh rather than one per scene.
 */
let pendingRepaint: "page" | "tab" | null = null;

/**
 * How to repaint the tab, installed by the plugin's wiring.
 *
 * The tab is one of the lists behind the dialog, not part of this feature;
 * the callback keeps this module from importing the tab's runtime back.
 */
let repaintTab: (() => void) | null = null;

export function setTabDecisionRepaint(repaint: () => void): void {
  repaintTab = repaint;
}

/** Applies the decisions made while the dialog was open, once. */
export function flushPendingDecisionRepaint(): void {
  const where = pendingRepaint;
  pendingRepaint = null;
  if (where === "page") announce();
  else if (where === "tab") repaintTab?.();
}

/**
 * What the dialog does once a decision has landed: close, stay, or move on.
 *
 * The choice is a reading preference (config/modal-behavior). "next" on the
 * last card closes the dialog, because there is nothing to move to.
 */
function settleAfterDecision(): void {
  const after = afterDecision();
  if (after === "next") {
    // The last card on the last page has no next scene: the turn finds no
    // page, and the dialog closes instead of sitting on a card that was just
    // decided.
    if (!dialogNavStep(1, () => closeSceneDialog())) closeSceneDialog();
    return;
  }
  if (after === "close") closeSceneDialog();
}

/**
 * Flip one decision kind on a scene.
 *
 * The store's own write replaces the other kind, so the current kind is read
 * first and one press means one direction. A failure leaves the scene as it
 * was (the store rolls its optimistic write back) and says so.
 */
function toggleDecision(kind: DecisionKind, item: SceneLike): Promise<void> {
  const endpoint = endpointOf(item);
  const scene = sceneFields(item);
  const sceneId = scene.id;
  if (!endpoint || !sceneId) return Promise.resolve();

  // The surface and the dialog generation are read at the click, not when
  // the write lands: a slow write can outlive the dialog that asked for it.
  const surface = dialogDecisionSurface();
  const session = dialogSequence();
  const wasKind = decisionKindOf(endpoint, sceneId) === kind;
  const write = wasKind
    ? clearDecision(kind, endpoint, sceneId)
    : setDecision(kind, endpoint, sceneId);
  return write.then((result) => {
    // The buttons re-read after a failure too: the store rolled the write
    // back, and they should show that rather than the click that failed.
    announceDecision();
    if (!result.ok) {
      toast(
        t("sdl.general.failed", {
          subject: t("sdl.decision.save"),
          message: pluginErrorMessage(result.error),
        }),
        { variant: "danger" }
      );
      return;
    }
    pendingRepaint = surface;
    // The dialog closed, reopened or stepped while the write was in flight.
    // The list it was opened over still owes the repaint, but the current
    // dialog is not this decision's to settle.
    if (session !== dialogSequence()) {
      flushPendingDecisionRepaint();
      return;
    }
    settleAfterDecision();
  });
}

/**
 * The hide toggle: add the scene to the list, or take it off.
 *
 * A hidden scene drops out of every Discover list, so the repaint waits for
 * the dialog to close (see `flushPendingDecisionRepaint`).
 */
export function toggleHideScene(item: SceneLike): Promise<void> {
  return toggleDecision("hidden", item);
}

/**
 * The "want" toggle: mark a scene for later, or take the mark off.
 *
 * It settles like any other decision — the after-decision preference is the
 * same setting for both marks — but a wanted row stays in the list, so the
 * repaint only refreshes its mark.
 */
export function toggleWantScene(item: SceneLike): Promise<void> {
  return toggleDecision("wanted", item);
}
