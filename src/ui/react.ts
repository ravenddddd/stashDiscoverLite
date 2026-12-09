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
  useReducer<S, A>(
    reducer: (state: S, action: A) => S,
    initial: S
  ): [S, (action: A) => void];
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
  /** React 18: a stable id, used by the tooltip wrapper. */
  useId(): string;
  cloneElement(
    element: Record<string, unknown>,
    props?: Record<string, unknown> | null
  ): unknown;
  /** A context, for one value a subtree shares (the grid's card width). */
  createContext<T>(defaultValue: T): ContextLike<T>;
  useContext<T>(context: ContextLike<T>): T;
}

/**
 * A context, as far as the plugin uses one. The Provider is a component at
 * runtime; typing it as a function is what JSX needs to accept it.
 */
export interface ContextLike<T> {
  Provider: (props: { value: T; children?: unknown }) => unknown;
}

export interface ReactDOMClientLike {
  createRoot(container: Element): {
    render(node: unknown): void;
    unmount(): void;
  };
}

/** react-dom, as far as the plugin needs it (`flushSync` is React 18's). */
export interface ReactDOMLike {
  flushSync?(update: () => void): void;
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

/**
 * Runs `update` and, when react-dom can, lets React commit it before
 * returning.
 *
 * A state update only schedules a render; a caller that has to read the
 * resulting DOM straight after the call (the dialog's page turn looks for the
 * new page's first card) needs the commit, not the schedule. Stash ships
 * react-dom 18 and hands the whole module to plugins as `PluginApi.ReactDOM`,
 * so `flushSync` is there; the check stays because the plugin's own type
 * declares only what it uses, and an older host simply keeps the update
 * asynchronous.
 */
export function flushSyncWork(update: () => void): void {
  const flush = pluginApi()?.ReactDOM?.flushSync;
  if (typeof flush === "function") flush(update);
  else update();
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

/**
 * One React member as a named export, for libraries that ask for it by name.
 *
 * esbuild compiles a dependency's `import * as React from "react"` and
 * `const React = require("react")` to our module's *namespace*, not to the
 * proxy above: `React.useRef` would then be a property of the namespace, and
 * only an exported binding answers. So the members a bundled library names are
 * re-exported here, each one a proxy that forwards reads and calls to the
 * host's React at call time.
 *
 * A read is forwarded as well as a call: `class X extends Component` reads
 * `proxy.prototype`, and JSX reads `Fragment`. Only used from third-party code
 * — the plugin's own components import the `React` proxy.
 */
function lazyMember(name: string): unknown {
  const target = () => {};
  return new Proxy(target, {
    get(_target, property) {
      const api = pluginApi()?.React as unknown as
        | Record<string, unknown>
        | undefined;
      const value = api?.[name];
      return value == null
        ? undefined
        : (value as Record<string, unknown>)[property as string];
    },
    apply(_target, thisArg, args) {
      const api = pluginApi()?.React as unknown as
        | Record<string, (...args: unknown[]) => unknown>
        | undefined;
      const value = api?.[name];
      if (!value) return undefined;
      // `thisArg` matters for the class API: react-onclickoutside calls
      // `Component.call(this, props)` to initialise its instance. Forwarding
      // without it ran the constructor against `undefined`.
      return (value as (...rest: unknown[]) => unknown).apply(thisArg, args);
    },
    construct(_target, args, newTarget) {
      const api = pluginApi()?.React as unknown as
        | Record<string, new (...rest: never[]) => unknown>
        | undefined;
      const value = api?.[name];
      if (!value) return {};
      return Reflect.construct(value, args, newTarget);
    },
  });
}

// The set a dependency may name. react-datepicker and react-popper between
// them touch the class API (`Component`, `createRef`) as well as the hooks.
export const Component = lazyMember("Component");
export const PureComponent = lazyMember("PureComponent");
export const Fragment = lazyMember("Fragment");
export const StrictMode = lazyMember("StrictMode");
export const Suspense = lazyMember("Suspense");
export const Children = lazyMember("Children");
export const createElement = lazyMember("createElement");
export const cloneElement = lazyMember("cloneElement");
export const createRef = lazyMember("createRef");
export const createContext = lazyMember("createContext");
export const isValidElement = lazyMember("isValidElement");
export const memo = lazyMember("memo");
export const forwardRef = lazyMember("forwardRef");
export const useContext = lazyMember("useContext");
export const useCallback = lazyMember("useCallback");
export const useDebugValue = lazyMember("useDebugValue");
export const useDeferredValue = lazyMember("useDeferredValue");
export const useEffect = lazyMember("useEffect");
export const useId = lazyMember("useId");
export const useImperativeHandle = lazyMember("useImperativeHandle");
export const useLayoutEffect = lazyMember("useLayoutEffect");
export const useMemo = lazyMember("useMemo");
export const useReducer = lazyMember("useReducer");
export const useRef = lazyMember("useRef");
export const useState = lazyMember("useState");
export const useSyncExternalStore = lazyMember("useSyncExternalStore");
export const useTransition = lazyMember("useTransition");
