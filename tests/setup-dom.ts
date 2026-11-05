/**
 * The smallest `PluginApi` a jsdom test needs.
 *
 * Modules that import Stash's components call `React.forwardRef` at import
 * time, and `src/native/*` reads Stash's React through the lazy proxy. In a
 * real page Stash assigns `window.PluginApi`; in a unit test nothing does, so
 * the import would throw before the test body runs.
 *
 * There is deliberately no `ReactDOMClient`: every mount function bails out
 * without it, so nothing renders and the tests only inspect the DOM the plugin
 * builds by hand.
 */
type StubWindow = Window & {
  PluginApi?: {
    React?: Record<string, unknown>;
    libraries?: Record<string, unknown>;
  };
};

const target = typeof window === "undefined" ? null : (window as StubWindow);
if (target && !target.PluginApi) {
  target.PluginApi = {
    React: {
      createElement: () => null,
      Fragment: "Fragment",
      forwardRef: (render: unknown) => render,
      memo: (component: unknown) => component,
    },
  };
}
