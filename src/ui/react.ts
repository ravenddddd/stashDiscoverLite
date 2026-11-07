/**
 * The React Stash already has, reached through `window.PluginApi`.
 *
 * Nothing here imports `react`: the bundle must not carry a second copy, and
 * Stash's own instance is what the rest of the page renders with. The accessor
 * is lazy — the plugin script may run before `PluginApi` is assigned — so a
 * TSX file can import `React` at module scope and still work.
 */

export interface ReactLike {
  createElement(
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ): unknown;
  Fragment: unknown;
  Children: {
    toArray(children: unknown): Array<Record<string, unknown>>;
  };
  useState<T>(
    initial: T | (() => T)
  ): [T, (next: T | ((previous: T) => T)) => void];
  useRef<T>(initial: T): { current: T };
  useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  useCallback<T extends (...args: never[]) => unknown>(
    callback: T,
    deps: readonly unknown[]
  ): T;
  forwardRef(
    render: (props: Record<string, unknown>, ref: unknown) => unknown
  ): unknown;
  useEffect(
    effect: () => undefined | (() => void),
    deps?: readonly unknown[]
  ): void;
  useLayoutEffect(
    effect: () => undefined | (() => void),
    deps?: readonly unknown[]
  ): void;
  useSyncExternalStore<T>(
    subscribe: (onChange: () => void) => () => void,
    getSnapshot: () => T,
    getServerSnapshot?: () => T
  ): T;
}

export interface ReactDOMLike {
  createPortal(node: unknown, container: Element): unknown;
  /** Present on React 18; used to commit a root synchronously. */
  flushSync?(callback: () => void): void;
}

export interface ReactDOMClientLike {
  createRoot(container: Element): {
    render(node: unknown): void;
    unmount(): void;
  };
}

interface PluginApiLike {
  React?: ReactLike;
  ReactDOM?: ReactDOMLike;
  ReactDOMClient?: ReactDOMClientLike;
}

function pluginApi(): PluginApiLike | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { PluginApi?: PluginApiLike }).PluginApi;
}

export function hasReact(): boolean {
  return Boolean(pluginApi()?.React);
}

export function getReactDOMClient(): ReactDOMClientLike | undefined {
  return pluginApi()?.ReactDOMClient;
}

/** The legacy react-dom module, for `flushSync`. */
export function getReactDOM(): ReactDOMLike | undefined {
  return pluginApi()?.ReactDOM;
}

/**
 * A forwarding object so `React.createElement` in compiled TSX resolves at call
 * time. Hooks are read the same way; they do not depend on `this`.
 */
export const React: ReactLike = new Proxy({} as ReactLike, {
  get(_target, property: string) {
    const api = pluginApi()?.React;
    if (!api) return undefined;
    return (api as unknown as Record<string, unknown>)[property];
  },
});

/**
 * The same object as a default export: third-party code that does
 * `import React from "react"` (zustand's React entry) resolves to the bundle's
 * alias, which points here.
 */
export default React;
