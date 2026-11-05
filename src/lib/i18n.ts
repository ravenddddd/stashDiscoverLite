/**
 * Message catalogs and the locale Stash reports.
 *
 * Text lives in `src/messages/<locale>.json`, keyed by a dotted path
 * (`error.timeout`, `panel.loading`). Code asks for a key; it never holds a
 * language pair. A missing key falls through the locale chain to English, so a
 * partially translated catalog still renders rather than showing a key.
 *
 * Locales: en, zh-Hans, zh-Hant and ja. Stash reports a BCP 47 tag; `zh-TW`
 * and friends are mapped to the script, not to a separate translation.
 *
 * `tc(zh, en)` is the legacy pair helper. It stays while `main.ts` and the lazy
 * discover bundle are migrated; new code calls `t`.
 *
 * The locale comes from Stash's Intl provider, which only exists inside the
 * React tree. `installIntlBridge` patches the app's root and renders a
 * zero-size component whose effect reads it. That is why the value arrives a
 * render late: the early UI is drawn in English and re-renders when
 * `sdr:locale-changed` fires.
 */
import en from "../messages/en.json";
import ja from "../messages/ja.json";
import zhHans from "../messages/zh-Hans.json";
import zhHant from "../messages/zh-Hant.json";

export const LOCALE_CHANGED_EVENT = "sdr:locale-changed";

export type Locale = "en" | "zh-Hans" | "zh-Hant" | "ja";

export type MessageParams = Record<string, string | number>;

const CATALOGS: Record<Locale, Record<string, string>> = {
  en: en as Record<string, string>,
  "zh-Hans": zhHans as Record<string, string>,
  "zh-Hant": zhHant as Record<string, string>,
  ja: ja as Record<string, string>,
};

/**
 * A BCP 47 tag to one of the four catalogs.
 *
 * Chinese is split by script, not by region: `zh-TW`, `zh-HK` and `zh-MO` are
 * written in Traditional; `zh`, `zh-CN`, `zh-SG` and `zh-Hans` in Simplified.
 * Anything unrecognised is English, which is also what an empty tag means
 * before Stash has reported a locale.
 */
export function resolveLocale(tag: string | null | undefined): Locale {
  const raw = String(tag ?? "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-");
  if (!raw) return "en";
  if (raw === "zh" || raw.startsWith("zh-")) {
    if (raw.includes("hant") || /\b(tw|hk|mo)\b/.test(raw)) return "zh-Hant";
    return "zh-Hans";
  }
  if (raw === "ja" || raw.startsWith("ja-")) return "ja";
  return "en";
}

/** Most specific first; a Traditional reader gets Simplified before English. */
export function localeChain(locale: Locale): Locale[] {
  switch (locale) {
    case "zh-Hant":
      return ["zh-Hant", "zh-Hans", "en"];
    case "zh-Hans":
      return ["zh-Hans", "en"];
    case "ja":
      return ["ja", "en"];
    default:
      return ["en"];
  }
}

function interpolate(text: string, params?: MessageParams): string {
  if (!params) return text;
  return text.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * The lookup itself, with the catalogs injectable so the fallback rule can be
 * tested without shipping incomplete translations.
 */
export function lookupMessage(
  catalogs: Record<string, Record<string, string> | undefined>,
  chain: readonly string[],
  key: string,
  params?: MessageParams
): string {
  for (const locale of chain) {
    const value = catalogs[locale]?.[key];
    if (typeof value === "string" && value) {
      return interpolate(value, params);
    }
  }
  return key;
}

let locale = "";

/** Sets the locale the rest of the plugin reads. Exported for the bridge and tests. */
export function setLocale(next: string): void {
  locale = next;
}

export function getLocale(): string {
  return locale;
}

export function getResolvedLocale(): Locale {
  return resolveLocale(locale);
}

export function isZh(): boolean {
  return !!locale && /^zh/i.test(locale);
}

/**
 * A catalog message. `{name}` placeholders are filled from `params`; a
 * placeholder with no value is left visible rather than silently blanked.
 */
export function t(
  key: string,
  params?: MessageParams,
  localeTag?: string
): string {
  return lookupMessage(
    CATALOGS,
    localeChain(resolveLocale(localeTag ?? locale)),
    key,
    params
  );
}

/**
 * The legacy Chinese/English pair helper.
 *
 * @deprecated Use `t` with a catalog key. This exists only for the sections of
 * `main.ts` and `discover.js` that have not been migrated yet.
 */
export function tc(zh: string, en: string): string {
  return isZh() ? zh : en;
}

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
