/**
 * The two actions the tab and the scene modal share: ignoring a scene, and the
 * notice strip both use when one fails.
 *
 * A decision is one row on the server (`decisions.set`), keyed by the source
 * and the scene; the UI's copy updates first so the card hides on the click.
 */
import { afterDecision } from "@/config/modal-behavior";
import { t } from "@/lib/i18n";
import { closeModal, modalNavStep } from "@/features/modal/controller";
import { DECISION_EVENT } from "@/features/modal/ui/actions";
import { pushSearchNotice } from "@/features/modal/search-state";
import { renderTabContent } from "@/features/tab/ui/render";
import { clear, kindOf, set } from "@/stores/decisions";
import { toast } from "@/ui/toast";

/**
 * Either the tab's catalog item or the scene modal's item. Both carry the
 * source on the item and the id on the scene.
 */
type SceneLike = {
  endpoint?: unknown;
  box?: unknown;
  scene?: unknown;
  _dp?: boolean;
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
    window.dispatchEvent(new CustomEvent("sdl:ignore-changed"));
  } catch {
    /* a missing CustomEvent support is not worth failing the ignore */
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

export function showModalNotice(text: string, type?: string): void {
  pushSearchNotice(text, type === "error" ? "error" : "info");
}

/**
 * Which list behind the dialog still needs a repaint for the decisions made
 * while it was open — and null when there is nothing to do.
 *
 * The store is updated on the click; the paint waits for the dialog to close,
 * so the cards do not flash under it once per decision, and a run of "next"
 * clicks ends with one refresh rather than one per scene.
 */
let pendingRepaint: "tab" | "discover" | null = null;

/** Applies the decisions made while the dialog was open, once. */
export function flushPendingDecisionRepaint(): void {
  const where = pendingRepaint;
  pendingRepaint = null;
  if (where === "discover") announce();
  else if (where === "tab") renderTabContent();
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
    if (!modalNavStep(1, () => closeModal())) closeModal();
    return;
  }
  if (after === "close") closeModal();
}

/**
 * The ignore toggle: add the scene to the list, or take it off.
 *
 * The store's own write replaces the other kind, and the button reads the
 * current kind first, so one press means one direction. A failure leaves the
 * scene as it was (the store rolls its optimistic write back) and says so.
 */
export function toggleIgnoreScene(item: SceneLike): void {
  const endpoint = endpointOf(item);
  const scene = sceneFields(item);
  const sceneId = scene.id;
  if (!endpoint || !sceneId) return;

  const wasIgnored = kindOf(endpoint, sceneId) === "ignored";
  const name = scene.title || scene.code || sceneId;
  const write = wasIgnored
    ? clear("ignored", endpoint, sceneId)
    : set("ignored", endpoint, sceneId);
  void write.then((result) => {
    // The buttons re-read after a failure too: the store rolled the write
    // back, and they should show that rather than the click that failed.
    announceDecision();
    if (!result.ok) {
      showModalNotice(
        t(wasIgnored ? "modal.unignoreFailed" : "modal.ignoreFailed"),
        "error"
      );
      return;
    }

    pendingRepaint = item._dp ? "discover" : "tab";
    settleAfterDecision();

    toast(t(wasIgnored ? "modal.unignored" : "modal.ignoredToast", { name }));
  });
}

/**
 * The "want" toggle: mark a scene for later, or take the mark off.
 *
 * Wanted and ignored are one decision per scene (the store replaces the other
 * kind), so this reads the current kind before writing and flips it. The
 * modal stays open: the mark is a bookmark, and the reader may keep looking.
 */
export function toggleWantScene(item: SceneLike): void {
  const endpoint = endpointOf(item);
  const scene = sceneFields(item);
  const sceneId = scene.id;
  if (!endpoint || !sceneId) return;

  const wasWanted = kindOf(endpoint, sceneId) === "wanted";
  const name = scene.title || scene.code || sceneId;
  const write = wasWanted
    ? clear("wanted", endpoint, sceneId)
    : set("wanted", endpoint, sceneId);
  void write.then((result) => {
    announceDecision();
    if (!result.ok) {
      showModalNotice(t("modal.wantFailed"), "error");
      return;
    }
    pendingRepaint = item._dp ? "discover" : "tab";
    settleAfterDecision();
    toast(t(wasWanted ? "modal.wantRemoved" : "modal.wantAdded", { name }));
  });
}
