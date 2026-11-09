/**
 * The two actions the tab and the scene modal share: ignoring a scene, and the
 * notice strip both use when one fails.
 *
 * A decision is one row on the server (`decisions.set`), keyed by the source
 * and the scene; the UI's copy updates first so the card hides on the click.
 */
import { t } from "@/lib/i18n";
import { closeModal } from "@/features/modal/controller";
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
    window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
  } catch {
    /* a missing CustomEvent support is not worth failing the ignore */
  }
}

export function showModalNotice(text: string, type?: string): void {
  pushSearchNotice(text, type === "error" ? "error" : "info");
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
    if (!result.ok) {
      showModalNotice(
        t(wasIgnored ? "modal.unignoreFailed" : "modal.ignoreFailed"),
        "error"
      );
      return;
    }

    closeModal();
    if (item._dp) announce();
    else renderTabContent();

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
    if (!result.ok) {
      showModalNotice(t("modal.wantFailed"), "error");
      return;
    }
    if (item._dp) announce();
    else renderTabContent();
    toast(t(wasWanted ? "modal.wantRemoved" : "modal.wantAdded", { name }));
  });
}
