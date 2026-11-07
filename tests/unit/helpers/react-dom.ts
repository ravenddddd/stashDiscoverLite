/**
 * Gives jsdom the two React entry points a mounted component needs.
 *
 * `tests/setup-dom.ts` deliberately leaves ReactDOMClient unset so that
 * DOM-building tests stay inert. A test that renders a React tree (the shared
 * scene card now used by the Discover grid) opts in with this helper and
 * unmounts what it mounted in `afterEach` — see `disposeAllReact`.
 */
// React and its DOM client are test-only dependencies, deliberately untyped
// here: the plugin types against Stash's lazy proxy (src/ui/react.ts).
// @ts-expect-error -- no type declarations for this module on purpose
import { flushSync } from "react-dom";
// @ts-expect-error -- no type declarations for this module on purpose
import { createRoot } from "react-dom/client";

type StubWindow = Window & { PluginApi?: Record<string, unknown> };

export function installReactDom(): void {
  if (typeof window === "undefined") return;
  const target = window as StubWindow;
  target.PluginApi = {
    ...(target.PluginApi || {}),
    ReactDOM: { flushSync },
    ReactDOMClient: { createRoot },
  };
}
