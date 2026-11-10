/**
 * The smallest `PluginApi` a jsdom test needs.
 *
 * Modules that import Stash's components call `React.forwardRef` at import
 * time, and `src/native/*` reads Stash's React through the lazy proxy. In a
 * real page Stash assigns `window.PluginApi`; in a unit test nothing does, so
 * the import would throw before the test body runs.
 *
 * React itself is a dev dependency used only here: the plugin still renders
 * with Stash's copy at runtime. `ReactDOMClient` is deliberately not set —
 * mounts bail out without it, so the DOM-building tests stay inert. A test that
 * renders a component opts in by assigning it (`tests/helpers/react-dom`).
 *
 * The Bootstrap namespace lives in `tests/helpers/native-stubs`, so a test
 * that has to replace `window.PluginApi` can put the same stubs back instead
 * of growing its own copy of Button/Card/Form.
 */
import { installNativeStubs } from "./helpers/native-stubs";

type StubWindow = Window & {
  PluginApi?: {
    React?: unknown;
    ReactDOMClient?: unknown;
    libraries?: Record<string, unknown>;
  };
};

const target = typeof window === "undefined" ? null : (window as StubWindow);
if (target) installNativeStubs();

// jsdom has no matchMedia; several Stash components branch on it at render.
const mediaTarget = target as unknown as {
  matchMedia?: (query: string) => unknown;
};
if (target && !mediaTarget.matchMedia) {
  mediaTarget.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  });
}
