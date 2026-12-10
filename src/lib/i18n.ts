/**
 * Message catalogs and the locale Stash reports.
 *
 * Text lives in `src/messages/<locale>.jsonc`, keyed by a dotted path
 * (`sdl.general.close`, `sdl.downloads.status.downloading`). Code asks for a key; it never holds a
 * language pair. A key missing from the chosen catalog reads English rather
 * than showing the key.
 *
 * Messages are ICU text and are formatted by Stash's own react-intl, through
 * `createIntl` from `PluginApi.libraries.Intl`; the plain `{name}` substitution
 * below is only the degradation path for a Stash that does not expose the
 * library. Dates, numbers and relative times use the same instance, so they
 * follow the interface language rather than the browser's. `tn` is the other
 * half of the same idea: text Stash already has is asked for by its native
 * message id instead.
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
 * zero-size component that reads it. Because that component sits before the
 * app's own children, the locale is set while rendering them: the first frame
 * already has the language. A language changed later re-renders the bridge,
 * which then fires `sdl:locale-changed` for the parts that draw themselves.
 */
import enGB from "../messages/en-GB.jsonc";
import jaJP from "../messages/ja-JP.jsonc";
import zhCN from "../messages/zh-CN.jsonc";
import zhTW from "../messages/zh-TW.jsonc";

export const LOCALE_CHANGED_EVENT = "sdl:locale-changed";

type MessageParams = Record<string, string | number>;

const CATALOGS = {
  "en-GB": enGB as Record<string, string>,
  "zh-CN": zhCN as Record<string, string>,
  "zh-TW": zhTW as Record<string, string>,
  "ja-JP": jaJP as Record<string, string>,
};

/** The catalog names are the type; adding a file adds a locale. */
type Locale = keyof typeof CATALOGS;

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

/**
 * The language the page's HTML declares, read at module load.
 *
 * Stash serves `<html lang="en">` and sets the real language once its app has
 * booted, so this is only a head start for deployments that render the
 * attribute correctly. What makes the plugin's own roots follow the language
 * is the bridge plus `LOCALE_CHANGED_EVENT`: a root that painted before the
 * app did re-renders (or redraws) when the event lands — see
 * `features/entity/native-pages.ts`.
 */
function declaredLocale(): string {
  try {
    return typeof document === "undefined"
      ? ""
      : String(document.documentElement?.lang ?? "");
  } catch {
    return "";
  }
}

let locale = declaredLocale();

/**
 * Sets the locale the rest of the plugin reads. Called during the bridge's
 * render — before the app's own children render — so the first frame already
 * has the language.
 */
export function setLocale(next: string): void {
  locale = next;
}

export function getLocale(): string {
  return locale;
}

/** react-intl's `IntlShape`, as far as this module needs it. */
interface IntlShapeLike {
  formatMessage: NativeFormatter;
  formatDate?(
    value: number | Date,
    options?: Intl.DateTimeFormatOptions
  ): string;
  formatNumber?(value: number, options?: Intl.NumberFormatOptions): string;
  formatRelativeTime?(
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    options?: Intl.RelativeTimeFormatOptions
  ): string;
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

/**
 * Formats dates, numbers and relative times in the same language as the text.
 *
 * The react-intl instance from `t` already knows the resolved locale, so
 * asking it keeps dates and numbers on the same CLDR rules as Stash's own
 * UI. A Stash that does not expose the library (or a test stub with only
 * `formatMessage`) falls back to the native Intl constructors with the same
 * resolved locale — never the browser's default.
 */
export function formatDate(
  value: number | Date,
  options?: Intl.DateTimeFormatOptions,
  localeTag?: string
): string {
  const tag = localeTag ?? locale;
  const intl = intlFor(tag);
  if (intl?.formatDate) {
    try {
      return intl.formatDate(value, options);
    } catch {
      // Fall through to the native formatter.
    }
  }
  return new Intl.DateTimeFormat(resolveLocale(tag), options).format(
    new Date(value)
  );
}

export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  localeTag?: string
): string {
  const tag = localeTag ?? locale;
  const intl = intlFor(tag);
  if (intl?.formatNumber) {
    try {
      return intl.formatNumber(value, options);
    } catch {
      // Fall through to the native formatter.
    }
  }
  return new Intl.NumberFormat(resolveLocale(tag), options).format(value);
}

/**
 * The unit word for a count, shaped by the locale's own rules: English
 * singular and plural, and the Chinese and Japanese unit words, which do not
 * inflect.
 *
 * Only the unit part comes back, because the number is in an editable field
 * beside it. `Intl.NumberFormat` is asked for the parts rather than
 * `Intl.DisplayNames`, which would answer "day" for every count; and the
 * locale is the resolved interface one, never the browser's default.
 */
export function unitWord(
  value: number,
  unit: Intl.NumberFormatOptions["unit"],
  display: "long" | "short" | "narrow" = "long"
): string {
  try {
    const parts = new Intl.NumberFormat(resolveLocale(locale), {
      style: "unit",
      unit,
      unitDisplay: display,
    }).formatToParts(value);
    return parts.find((part) => part.type === "unit")?.value ?? String(unit);
  } catch {
    return String(unit);
  }
}

export function formatRelativeTime(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  localeTag?: string
): string {
  const tag = localeTag ?? locale;
  const intl = intlFor(tag);
  if (intl?.formatRelativeTime) {
    try {
      return intl.formatRelativeTime(value, unit, { numeric: "auto" });
    } catch {
      // Fall through to the native formatter.
    }
  }
  return new Intl.RelativeTimeFormat(resolveLocale(tag), {
    numeric: "auto",
  }).format(value, unit);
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
type NativeFormatter = (
  descriptor: { id: string; defaultMessage?: string },
  values?: MessageParams
) => string;

interface PluginApiLike {
  React?: ReactLike;
  patch?: {
    before(name: string, fn: (...args: unknown[]) => unknown[]): void;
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
      // Applied while rendering, not in an effect. The bridge is the first
      // child of the app's node and the rest of the app renders after it in
      // the same pass, so everything drawn below already sees the language.
      // An effect would run after that frame commits — the English first
      // paint on a reload.
      if (typeof intl.formatMessage === "function") {
        setNativeFormatter(intl.formatMessage);
      }
      const next = intl.locale ?? "";
      if (next && next !== locale) setLocale(next);

      // Stash loads its catalog asynchronously, so a language change reaches
      // the provider's locale before its messages do: the formatter, and
      // every native string drawn from it, is one step behind until the
      // import lands. The parts outside this tree repaint on this event, and
      // their repaint has to wait for the messages as well as the tag — the
      // formatter's identity changes exactly when they arrive.
      const formatMessage = intl.formatMessage;
      React.useEffect(() => {
        // Deferred: at mount the listeners attach after this effect, and
        // dispatching synchronously would fire before any of them exists.
        const timer = setTimeout(() => {
          window.dispatchEvent(new CustomEvent(LOCALE_CHANGED_EVENT));
        }, 0);
        return () => clearTimeout(timer);
      }, [next, formatMessage]);
      return null;
    }

    // The whole argument list comes back: React hands a function component
    // `(props, legacyContext)`, and later `after` hooks read the render from
    // the last position — dropping the context shifts them (see
    // `native/plugin-api.beforeProps`).
    patch.before("App", (...args: unknown[]) => {
      const props = args[0] as { children?: unknown } | undefined;
      return [
        {
          children: React.createElement(
            React.Fragment,
            null,
            React.createElement(IntlBridge, null),
            props?.children
          ),
        },
        ...args.slice(1),
      ];
    });
  } catch (e) {
    console.warn("[SDL] i18n bridge unavailable:", e);
  }
}
