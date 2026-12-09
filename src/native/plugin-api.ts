/**
 * The pieces of Stash's `PluginApi` the main bundle touches.
 *
 * One typed accessor instead of a `window as Window & {...}` cast per module.
 * The object itself is optional — a plugin script can run before Stash assigns
 * it — and the interface lists the keys the plugin relies on; callers guard
 * the optional ones (an older Stash may miss a library).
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
  FontAwesomeRegular?: Record<string, unknown>;
  /** Stash's own react-intl module (`useIntl`, `FormattedMessage`, ...). */
  Intl?: Record<string, unknown>;
  Mousetrap?: {
    bind(keys: string, handler: (event: KeyboardEvent) => void): void;
    /** The handler narrows the unbind to that callback, not the whole key. */
    unbind(keys: string, handler?: (event: KeyboardEvent) => void): void;
  };
  /** Stash's Apollo namespace, for the bulk link. */
  Apollo?: Record<string, unknown>;
  /** react-select, which Stash's own bulk-dialog fields are drawn with. */
  ReactSelect?: Record<string, unknown>;
  /** Stash's slick carousel, the front page's rows. */
  ReactSlick?: Record<string, unknown>;
}

/**
 * The patch hooks: an "after" hook sees the props, the context and the render.
 *
 * A "before" hook returns the **whole argument list** it wants the component
 * called with, not just the props; see `beforeProps`.
 */
export interface PatchLike {
  after(
    component: string,
    hook: (props: unknown, context: unknown, original: unknown) => unknown
  ): void;
  before(component: string, hook: (...args: unknown[]) => unknown): unknown;
  instead?(component: string, hook: (...args: unknown[]) => unknown): unknown;
}

/**
 * A `patch.before` hook that rewrites the props and keeps every other
 * argument.
 *
 * React calls a function component with `(props, legacyContext)`, and Stash's
 * patch chain threads the argument list to every later hook:
 *
 *     args = beforeHook(...args);
 *     result = component(...args);
 *     result = afterHook(...args, result);
 *
 * Returning only `[props]` therefore truncates the list. An `after` hook
 * written as `(props, context, original)` then reads the render as its
 * `context` and `undefined` as its `original`; returning that `original`
 * blanks the component. This is not hypothetical: the user's
 * external-player-launcher patches `SettingGroup` with such an `after` hook,
 * and the plugin's before-hook on the same component made Stash's About page
 * lose its version block and the plugin cards lose their settings.
 *
 * `rewrite` returns `undefined` to mean "leave the arguments untouched".
 */
export function beforeProps(
  rewrite: (
    props: Record<string, unknown> | null | undefined
  ) => Record<string, unknown> | null | undefined
): (...args: unknown[]) => unknown[] {
  return (...args: unknown[]) => {
    const next = rewrite(args[0] as Record<string, unknown> | null | undefined);
    if (next === undefined || next === null) return args;
    return [next, ...args.slice(1)];
  };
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

/** One lightbox visual file; Stash draws a `VideoFile` as a `<video>`. */
export interface LightboxVisualFileLike {
  __typename?: string;
  path?: string;
  width?: number;
  height?: number;
  video_codec?: string;
}

/** One entry as Stash's lightbox takes it: a URL per size, and its file. */
export interface LightboxImageLike {
  paths: { image?: string; thumbnail?: string; preview?: string };
  visual_files?: LightboxVisualFileLike[];
}

/** The lightbox opener Stash's `useLightbox` returns. */
export type LightboxShow = (props: {
  images: LightboxImageLike[];
  initialIndex?: number;
  showNavigation?: boolean;
  slideshowEnabled?: boolean;
}) => void;

/** The hook functions Stash exposes (`PluginApi.hooks`). */
export interface HooksLike {
  useToast?(): {
    toast(item: ToastItemLike): void;
    success?(message: unknown): void;
    error?(error: unknown): void;
  };
  useLightbox?(): LightboxShow;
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
  /** Stash's own utilities, such as `StashService` for the Apollo client. */
  utils?: Record<string, unknown>;
}

export function pluginApi(): PluginApiLike | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { PluginApi?: PluginApiLike }).PluginApi;
}
