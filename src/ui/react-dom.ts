/**
 * The react-dom Stash already has, for the same reason `ui/react.ts` exists.
 *
 * `react-datepicker` pulls in `react-onclickoutside`, which requires
 * `react-dom` for `findDOMNode`. Without this alias esbuild bundles a second
 * react-dom from node_modules; that copy talks to its own `react`, which is
 * this bundle's shim rather than a real React, and the page dies at load with
 * `ReactCurrentDispatcher` undefined.
 *
 * Stash hands plugins the whole `react-dom` module as `PluginApi.ReactDOM`, so
 * the members are read from there at call time. Named exports exist because a
 * CommonJS dependency compiles to `require("react-dom").findDOMNode`, which
 * resolves through this module's namespace.
 */

interface PluginApiLike {
  ReactDOM?: Record<string, unknown>;
}

function pluginApi(): PluginApiLike | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { PluginApi?: PluginApiLike }).PluginApi;
}

function lazyMember(name: string): unknown {
  const target = () => {};
  return new Proxy(target, {
    get(_target, property) {
      const api = pluginApi()?.ReactDOM;
      const value = api?.[name];
      return value == null
        ? undefined
        : (value as Record<string, unknown>)[property as string];
    },
    apply(_target, _thisArg, args) {
      const api = pluginApi()?.ReactDOM as unknown as
        | Record<string, (...args: unknown[]) => unknown>
        | undefined;
      const value = api?.[name];
      if (!value) return undefined;
      return (value as (...rest: unknown[]) => unknown)(...args);
    },
  });
}

/** The module itself, for `import ReactDOM from "react-dom"`. */
export const ReactDOM = new Proxy(
  {},
  {
    get(_target, property) {
      return pluginApi()?.ReactDOM?.[property as string];
    },
  }
) as unknown;

export default ReactDOM;

// The members a dependency may name.
export const findDOMNode = lazyMember("findDOMNode");
export const createPortal = lazyMember("createPortal");
export const flushSync = lazyMember("flushSync");
export const unstable_batchedUpdates = lazyMember("unstable_batchedUpdates");
export const version = lazyMember("version");
export const render = lazyMember("render");
export const unmountComponentAtNode = lazyMember("unmountComponentAtNode");
