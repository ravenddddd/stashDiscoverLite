/**
 * The pieces of Stash's `PluginApi` the main bundle touches.
 *
 * One typed accessor instead of a `window as Window & {...}` cast per module.
 * Everything is optional because a plugin script can run before Stash assigns
 * the object, and an older Stash may miss a key: the callers check.
 */
import type { ReactLike } from "../ui/react";

export interface ReactDOMLike {
  createPortal(node: unknown, container: Element): unknown;
}

export interface LibrariesLike {
  Bootstrap: Record<string, unknown>;
  ReactRouterDOM: Record<string, unknown>;
  ReactFontAwesome: { FontAwesomeIcon: unknown };
  FontAwesomeSolid: Record<string, unknown>;
  /** Stash's own react-intl module (`useIntl`, `FormattedMessage`, ...). */
  Intl?: Record<string, unknown>;
}

/** The patch hooks: an "after" hook sees the props, the context and the render. */
export interface PatchLike {
  after(
    component: string,
    hook: (props: unknown, context: unknown, original: unknown) => unknown
  ): void;
  before(component: string, hook: (props: unknown) => unknown): unknown;
}

/** The GraphQL hooks Stash exposes to plugin components. */
export interface GqlLike {
  useConfigurationQuery(): { data?: unknown };
}

/** One toast, as Stash's provider takes it. */
export interface ToastItemLike {
  content: unknown;
  variant?: "success" | "danger" | "warning";
  delay?: number;
  priority?: number;
}

/** The hook functions Stash exposes (`PluginApi.hooks`). */
export interface HooksLike {
  useToast?(): {
    toast(item: ToastItemLike): void;
    success?(message: unknown): void;
    error?(error: unknown): void;
  };
}

export interface PluginApiLike {
  React: ReactLike;
  ReactDOM: ReactDOMLike;
  patch: PatchLike;
  register: { route(path: string, component: unknown): void };
  GQL: GqlLike;
  libraries: LibrariesLike;
  hooks?: HooksLike;
  components?: Record<string, unknown>;
}

export function pluginApi(): PluginApiLike | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { PluginApi?: PluginApiLike }).PluginApi;
}
