/**
 * Message catalogs and the locale Stash reports.
 *
 * Text lives in `src/messages/<locale>.json`, keyed by a dotted path
 * (`error.timeout`, `panel.loading`). Code asks for a key; it never holds a
 * language pair. A key missing from the chosen catalog reads English rather
 * than showing the key.
 *
 * Messages are ICU text and are formatted by Stash's own react-intl, through
 * `createIntl` from `PluginApi.libraries.Intl`; the plain `{name}` substitution
 * below is only the degradation path for a Stash that does not expose the
 * library. `tn` is the other half of the same idea: text Stash already has is
 * asked for by its native message id instead.
 *
 * Locales: en-GB, zh-CN, zh-TW and ja-JP — Stash's own codes for its interface
 * language, so the reported tag is the lookup key. `en-GB` is the complete
 * catalog and the base the others read; `en-US` and every language without a
 * catalog fall back to it, the same role en-GB plays inside Stash itself.
 *
 * `main.ts` and the lazy discover bundle have not moved to keys yet; their
 * text is English until they do.
 *
 * The locale comes from Stash's Intl provider, which only exists inside the
 * React tree. `installIntlBridge` patches the app's root and renders a
 * zero-size component whose effect reads it. That is why the value arrives a
 * render late: the early UI is drawn in English and re-renders when
 * `sdr:locale-changed` fires.
 */
import enGB from "../messages/en-GB.json";
import jaJP from "../messages/ja-JP.json";
import zhCN from "../messages/zh-CN.json";
import zhTW from "../messages/zh-TW.json";

export const LOCALE_CHANGED_EVENT = "sdr:locale-changed";

export type MessageParams = Record<string, string | number>;

const CATALOGS = {
  "en-GB": enGB as Record<string, string>,
  "zh-CN": zhCN as Record<string, string>,
  "zh-TW": zhTW as Record<string, string>,
  "ja-JP": jaJP as Record<string, string>,
};

/** The catalog names are the type; adding a file adds a locale. */
export type Locale = keyof typeof CATALOGS;

const LOCALE_CODES: ReadonlySet<string> = new Set(Object.keys(CATALOGS));

function isLocale(tag: string): tag is Locale {
  return LOCALE_CODES.has(tag);
}

/**
 * The catalog for the language Stash reports.
 *
 * The names are Stash's own codes, so there is nothing to map; a language
 * without a catalog, and the empty value before the bridge reports one, reads
 * `en-GB`.
 */
export function resolveLocale(tag: string | null | undefined): Locale {
  return tag && isLocale(tag) ? tag : "en-GB";
}

const PLACEHOLDER = /\{([a-zA-Z0-9_]+)\}/g;

function interpolate(text: string, params?: MessageParams): string {
  if (!params) return text;
  return text.replace(PLACEHOLDER, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

let locale = "";

/** The stored copy the lazy page bundle reads: it gets its own module instance. */
const LOCALE_KEY = "SDR:locale";

/** Sets the locale the rest of the plugin reads. Exported for the bridge and tests. */
export function setLocale(next: string): void {
  locale = next;
  // The Discover page is a separate script with its own copy of this module;
  // the session is the only channel between the two instances.
  try {
    if (next) sessionStorage.setItem(LOCALE_KEY, next);
  } catch {
    // No storage: that bundle stays in English for this load.
  }
}

/**
 * The locale the main bundle resolved, for the lazy bundle to adopt at startup.
 *
 * Empty when the main bundle has not reported one yet; the caller keeps its
 * own default (which falls back to en-GB).
 */
export function storedLocale(): string {
  try {
    return sessionStorage.getItem(LOCALE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function getLocale(): string {
  return locale;
}

/** react-intl's `IntlShape.formatMessage`, as far as this module needs it. */
interface IntlShapeLike {
  formatMessage: NativeFormatter;
}

/** react-intl's `createIntl`, when the running Stash exposes it. */
export interface IntlLibraryLike {
  createIntl?(config: {
    locale: string;
    messages: Record<string, string>;
    defaultLocale?: string;
    onError?: (error: unknown) => void;
  }): IntlShapeLike;
}

let intlOverride: IntlLibraryLike | null | undefined;
let intlShape: { locale: Locale; intl: IntlShapeLike } | null = null;

/**
 * Tests hand in the real library; the running plugin asks `PluginApi` (an
 * explicit `null` means "no library", which exercises the fallback).
 */
export function setIntlLibrary(next: IntlLibraryLike | null): void {
  intlOverride = next;
  intlShape = null;
}

function intlLibrary(): IntlLibraryLike | undefined {
  if (intlOverride !== undefined) return intlOverride ?? undefined;
  return pluginApi()?.libraries?.Intl;
}

/** One `IntlShape` per locale; a language change rebuilds it. */
function intlFor(tag: string): IntlShapeLike | null {
  const library = intlLibrary();
  if (!library?.createIntl) return null;
  const resolved = resolveLocale(tag);
  if (intlShape?.locale === resolved) return intlShape.intl;
  const intl = library.createIntl({
    locale: resolved,
    defaultLocale: "en-GB",
    messages: CATALOGS[resolved],
    // A missing argument leaves its placeholder visible; the catalog test
    // catches malformed messages, so a stack per render would only be noise.
    onError: () => {},
  });
  intlShape = { locale: resolved, intl };
  return intl;
}

/**
 * A catalog message, formatted by Stash's react-intl when it is available.
 *
 * The catalogs are kept complete (the governance test pins it), so the
 * chosen catalog answers; `en-GB` is the `defaultMessage` for a key that is
 * somehow missing, and the key itself is the last resort. A malformed message
 * falls back to plain `{name}` substitution rather than breaking the screen.
 */
export function t(
  key: string,
  params?: MessageParams,
  localeTag?: string
): string {
  const tag = localeTag ?? locale;
  const intl = intlFor(tag);
  if (intl) {
    try {
      return intl.formatMessage(
        { id: key, defaultMessage: CATALOGS["en-GB"][key] ?? key },
        params
      );
    } catch {
      // Fall through to the plain lookup.
    }
  }
  const value = CATALOGS[resolveLocale(tag)][key] ?? CATALOGS["en-GB"][key];
  return typeof value === "string" && value ? interpolate(value, params) : key;
}

let nativeFormat: NativeFormatter | null = null;

/** Installed by the bridge; exported so tests can drive `tn` directly. */
export function setNativeFormatter(next: NativeFormatter | null): void {
  nativeFormat = next;
}

/**
 * Stash's own message for `id`.
 *
 * The gender names, "at production" and the scene detail labels already exist
 * in Stash's catalog; reading them from there keeps the wording identical to
 * the rest of the UI, follows a user's custom locale overrides, and picks up
 * distinctions the plugin does not carry (Stash names the transgender genders
 * separately). Stash's messages are en-GB merged with the chosen language, so
 * an id Stash ships always resolves to at least English.
 *
 * Without the bridge — a Stash that does not expose Intl — there is nothing
 * to ask, and the id itself is the only text left to show.
 */
export function tn(id: string, params?: MessageParams): string {
  if (!nativeFormat) return id;
  try {
    return nativeFormat({ id }, params);
  } catch {
    return id;
  }
}

interface ReactLike {
  createElement(type: unknown, props: unknown, ...children: unknown[]): unknown;
  Fragment: unknown;
  useEffect(effect: () => void, deps?: unknown[]): void;
}

interface IntlLike {
  locale?: string;
  formatMessage?(
    descriptor: { id: string; defaultMessage?: string },
    values?: MessageParams
  ): string;
}

/** react-intl's formatter, as the bridge hands it over. */
export type NativeFormatter = (
  descriptor: { id: string; defaultMessage?: string },
  values?: MessageParams
) => string;

interface PluginApiLike {
  React?: ReactLike;
  patch?: {
    before(
      name: string,
      fn: (props: { children?: unknown }) => unknown[]
    ): void;
  };
  libraries?: { Intl?: IntlLibraryLike & { useIntl(): IntlLike } };
}

function pluginApi(): PluginApiLike | undefined {
  if (typeof window === "undefined") return undefined;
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
        // The formatter is refreshed on every render: a language change swaps
        // it along with the messages the provider holds.
        if (typeof intl.formatMessage === "function") {
          setNativeFormatter(intl.formatMessage);
        }
        const next = intl.locale ?? "";
        if (next === locale) return;
        setLocale(next);
        // Static/early-rendered UI (the discover nav item renders before this
        // effect fills the locale) re-renders on this event. setTimeout(0):
        // sibling effects attach their listeners in tree order AFTER this one
        // runs — dispatching synchronously would fire before any listener
        // exists.
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent(LOCALE_CHANGED_EVENT));
        }, 0);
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
