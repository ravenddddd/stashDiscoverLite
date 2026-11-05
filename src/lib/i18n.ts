/**
 * The plugin's two languages.
 *
 * The UI follows Stash's own interface language: the plugin's text is written
 * as a Chinese/English pair and `tc` picks one. Until Stash reports a locale,
 * English is what is shown — the same as upstream, and the safe default for a
 * plugin installed on any instance.
 *
 * The locale comes from Stash's Intl provider, which only exists inside the
 * React tree. `installIntlBridge` patches the app's root and renders a
 * zero-size component whose effect reads it. That is why the value arrives a
 * render late: the early UI is drawn in English and re-renders when
 * `sdr:locale-changed` fires.
 */

export const LOCALE_CHANGED_EVENT = "sdr:locale-changed";

interface ReactLike {
  createElement(type: unknown, props: unknown, ...children: unknown[]): unknown;
  Fragment: unknown;
  useEffect(effect: () => void, deps?: unknown[]): void;
}

interface IntlLike {
  locale?: string;
}

export interface PluginApiLike {
  React?: ReactLike;
  patch?: {
    before(
      name: string,
      fn: (props: { children?: unknown }) => unknown[]
    ): void;
  };
  libraries?: { Intl?: { useIntl(): IntlLike } };
}

let locale = "";

/** Sets the locale the rest of the plugin reads. Exported for the bridge and tests. */
export function setLocale(next: string): void {
  locale = next;
}

export function getLocale(): string {
  return locale;
}

export function isZh(): boolean {
  return !!locale && /^zh/i.test(locale);
}

export function tc(zh: string, en: string): string {
  return isZh() ? zh : en;
}

function pluginApi(): PluginApiLike | undefined {
  return (window as Window & { PluginApi?: PluginApiLike }).PluginApi;
}

/**
 * Teaches the plugin what language Stash is in.
 *
 * Does nothing on a Stash that does not expose an Intl library — the plugin
 * then stays in English rather than failing to load.
 */
export function installIntlBridge(api = pluginApi()): void {
  try {
    if (!api?.React || !api.patch || !api.libraries?.Intl) return;
    const React = api.React;
    const patch = api.patch;
    const intlLibrary = api.libraries.Intl;

    function IntlBridge(): null {
      const intl = intlLibrary.useIntl();
      React.useEffect(() => {
        const next = intl.locale ?? "";
        if (next === locale) return;
        setLocale(next);
        // Static/early-rendered UI (the discover nav item renders before this
        // effect fills the locale) re-renders on this event. setTimeout(0):
        // sibling effects attach their listeners in tree order AFTER this one
        // runs — dispatching synchronously would fire before any listener
        // exists.
        try {
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent(LOCALE_CHANGED_EVENT));
          }, 0);
        } catch {
          // The event is best-effort; the locale itself is already set.
        }
      });
      return null;
    }

    patch.before("App", (props) => [
      {
        children: React.createElement(
          React.Fragment,
          null,
          React.createElement(IntlBridge, null),
          props.children
        ),
      },
    ]);
  } catch (e) {
    console.warn("[SDR] i18n bridge unavailable:", e);
  }
}
