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
 * renders a component opts in by assigning it.
 */
// React is a test-only dependency and is deliberately untyped: the plugin's
// source types against Stash's lazy proxy (`src/ui/react.ts`), not npm's React,
// and pulling @types/react in would replace the JSX namespace for every file.
// @ts-expect-error -- no type declarations for this module on purpose
import * as React from "react";

type StubWindow = Window & {
  PluginApi?: {
    React?: unknown;
    ReactDOMClient?: unknown;
    libraries?: Record<string, unknown>;
  };
};

const target = typeof window === "undefined" ? null : (window as StubWindow);
if (target && !target.PluginApi) {
  target.PluginApi = { React };
  // The two react-bootstrap pieces the performer page renders. Tabs simply
  // yields its Tab children, and Tab its content: the assertions are about the
  // content, not the tab chrome.
  target.PluginApi.libraries = {
    Bootstrap: {
      Tabs: (props: { children?: unknown }) =>
        React.createElement(React.Fragment, null, props.children),
      Tab: (props: { children?: unknown }) =>
        React.createElement(React.Fragment, null, props.children),
    },
  };
}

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
