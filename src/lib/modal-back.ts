/**
 * Delegated layers on top of the browser history.
 *
 * A dialog that can be dismissed with the back button pushes one entry when it
 * opens. Because one user action can open several dialogs (the scene modal, a
 * nested performer sheet), each open holds a layer; back closes the top layer
 * first and only then leaves the page.
 *
 * `release` is for a dialog closed by its own close button: it pops the entry
 * it pushed so the user does not have to press back twice afterwards. The
 * popstate handler marks a layer `byBack` first, which is how `release` knows
 * the entry is already gone and must not call `history.back()` again.
 */
export interface BackLayerHandle {
  /** Pushes a history entry; returns its id (0 when the push failed). */
  hold(close: () => void): number;
  /** Replaces a layer's close callback without touching history. */
  rebind(id: number, close: () => void): boolean;
  /** Pops the layer's entry unless the back button already consumed it. */
  release(id: number): void;
}

interface Layer {
  id: number;
  close: () => void;
  byBack: boolean;
}

const layers: Layer[] = [];
let seq = 0;
let echo = 0;

export const modalBack: BackLayerHandle = {
  hold(close) {
    const layer: Layer = { id: ++seq, close, byBack: false };
    try {
      history.pushState({ sdrBack: layer.id }, "", location.href);
    } catch {
      // No history access: the dialog still works, it can only be closed by
      // its own button. Never hijack the back button in that case.
      return 0;
    }
    layers.push(layer);
    return layer.id;
  },

  // A dialog rebuilt in place (the import fix dialog's "select all", for
  // example) reuses its layer but swaps the callback: otherwise back calls a
  // torn-down overlay and the layer gets eaten while the new dialog stays.
  rebind(id, close) {
    if (!id) return false;
    for (let index = layers.length - 1; index >= 0; index--) {
      const layer = layers[index];
      if (layer && layer.id === id) {
        layer.close = close;
        return true;
      }
    }
    return false;
  },

  release(id) {
    if (!id) return;
    let index = -1;
    for (let i = layers.length - 1; i >= 0; i--) {
      if (layers[i]?.id === id) {
        index = i;
        break;
      }
    }
    if (index === -1) return;
    const layer = layers[index];
    if (!layer) return;
    layers.splice(index, 1);
    if (layer.byBack) return; // already popped by the back button
    echo++;
    try {
      history.back();
    } catch {
      echo--;
    }
  },
};

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (echo > 0) {
      echo--;
      return;
    }
    if (!layers.length) return; // a normal page navigation
    const layer = layers[layers.length - 1];
    if (!layer) return;
    layer.byBack = true;
    try {
      layer.close();
    } catch (error) {
      console.error("[SDR] close on back:", error);
    }
    const index = layers.indexOf(layer);
    if (index !== -1) layers.splice(index, 1); // release skipped by close()
  });
}
