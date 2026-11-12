// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Stash's own toast, reached through `PluginApi.hooks.useToast`.
 *
 * The hook is a React context consumer, so it can only run inside Stash's
 * component tree. A bridge component is patched into `App` (inside
 * `ToastProvider`) and hands the hook's object here; the rest of the plugin
 * calls the imperative `toast()` below. The provider draws the toast — position,
 * animation, colours, autohide and the error dialog all stay native.
 */
import { beforeProps, pluginApi } from "@/native/plugin-api";
import { React } from "@/ui/react";

export type ToastVariant = "success" | "danger" | "warning";

export interface ToastOptions {
  duration?: number;
  title?: string;
  variant?: ToastVariant;
}

interface ToastApi {
  toast(item: {
    content: unknown;
    variant?: ToastVariant;
    delay?: number;
  }): void;
}

let api: ToastApi | null = null;

/**
 * Patch the hook into the tree once. `useToast` throws outside its provider,
 * and App's patched container renders inside it (the same seam the i18n
 * bridge uses).
 */
export function installToastBridge(): void {
  const instance = pluginApi();
  const useToast = instance?.hooks?.useToast;
  if (!instance || typeof useToast !== "function") {
    // An older Stash without the hook: toasts simply do not appear.
    return;
  }
  const readToast = useToast;

  function ToastBridge(): null {
    const toastApi = readToast();
    React.useEffect(() => {
      api = toastApi;
      return () => {
        if (api === toastApi) api = null;
      };
    }, [toastApi]);
    return null;
  }

  try {
    // The whole argument list comes back: see `beforeProps` — other plugins'
    // after-hooks on `App` read the render from the argument list's end.
    instance.patch.before(
      "App",
      beforeProps((props) => ({
        children: React.createElement(
          React.Fragment,
          null,
          React.createElement(ToastBridge, null),
          props?.children
        ),
      }))
    );
  } catch (e) {
    console.warn("[SDL] toast bridge unavailable:", e);
  }
}

export function toast(text: string, opts: ToastOptions = {}): void {
  const variant = opts.variant ?? "success";
  // Native defaults: three seconds, five for errors.
  const delay = opts.duration ?? (variant === "danger" ? 5000 : 3000);
  api?.toast({ content: text, variant, delay });
}
