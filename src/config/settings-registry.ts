/**
 * The settings registry: every key the plugin stores, with its type and
 * default, in one place (`settings.json`).
 *
 * The same file is what the Python backend reads (the build copies it beside
 * `backend/`), so a default cannot be true on one side and false on the other,
 * and a key that is not here is a typo the compiler catches rather than a
 * setting that silently answers its default forever.
 *
 * The accessors below are the only readers: `settingBool(settings, "autoScan")`
 * takes its default from the registry, so call sites no longer spell one.
 * `settingFlag` stays as the coercion primitive for the two provider
 * switches whose unset answer is "on when it was configured".
 */
import registry from "./settings.json";

type SettingType = "bool" | "string" | "number" | "enum" | "json";

interface SettingSpec {
  type: SettingType;
  default?: unknown;
  /** `enum` only: the accepted values, in the order a control should offer. */
  values?: readonly string[];
  /** `number` only. */
  min?: number;
  max?: number;
  /** A credential: excluded from any settings export unless asked for. */
  secret?: boolean;
  /** Unset means "on when it was configured" rather than the `default`. */
  configured?: boolean;
}

export type SettingKey = keyof typeof registry.keys;

export const SETTINGS = registry.keys as Record<SettingKey, SettingSpec>;

/** The boolean spellings Stash hands back, mixed strings and booleans. */
function asFlag(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!text) return fallback;
  return text === "true" || text === "1" || text === "yes" || text === "on";
}

/** The registry default for one key, whatever its type. */
export function settingDefault(key: SettingKey): unknown {
  return SETTINGS[key].default;
}

/** A read of one setting, by key; `undefined` when it was never stored. */
export function settingValue(
  settings: Record<string, unknown> | null | undefined,
  key: SettingKey
): unknown {
  return settings?.[key];
}

/**
 * The registry's readers. Each takes the whole map and the key, so the default
 * comes from `settings.json` rather than from the call site.
 */
export function settingBool(
  settings: Record<string, unknown> | null | undefined,
  key: SettingKey
): boolean {
  return asFlag(settings?.[key], settingDefault(key) === true);
}

/** The stored text, trimmed; unset or blank reads as the registry default. */
export function settingText(
  settings: Record<string, unknown> | null | undefined,
  key: SettingKey
): string {
  const raw = settings?.[key];
  const text = String(raw ?? "").trim();
  if (text) return text;
  return String(settingDefault(key) ?? "");
}

/** A number, clamped to the registry's `min`/`max` when it declares them. */
export function settingNumber(
  settings: Record<string, unknown> | null | undefined,
  key: SettingKey
): number {
  return settingNumberClamped(key, settings?.[key]);
}

/** One raw value for `key`, clamped the way every reader of it clamps. */
export function settingNumberClamped(key: SettingKey, value: unknown): number {
  const spec = SETTINGS[key];
  const fallback = typeof spec.default === "number" ? spec.default : 0;
  const parsed = Number.parseInt(String(value ?? ""), 10);
  // Zero is the empty field's old stand-in and the backend reads it as
  // "unset": every number setting here has a positive default and minimum.
  let number = Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  if (typeof spec.min === "number") number = Math.max(spec.min, number);
  if (typeof spec.max === "number") number = Math.min(spec.max, number);
  return number;
}

/** One of the registry's values; anything else reads as the default. */
function readEnum(
  settings: Record<string, unknown> | null | undefined,
  key: SettingKey,
  strict: boolean
): string {
  const spec = SETTINGS[key];
  const raw = String(settings?.[key] ?? "")
    .trim()
    .toLowerCase();
  if (spec.values?.includes(raw)) return raw;
  if (strict && raw) throw new Error(`unknown ${key}: ${raw}`);
  return String(spec.default ?? raw);
}

/** One of the registry's values; anything else reads as the default. */
export function settingEnum(
  settings: Record<string, unknown> | null | undefined,
  key: SettingKey
): string {
  return readEnum(settings, key, false);
}

/**
 * One of the registry's values; a present but unknown value is an error.
 *
 * The setting UI stays usable on a corrupt save (the lenient `settingEnum`
 * still answers the default), but a request must not silently speak another
 * provider's protocol.
 */
export function settingEnumStrict(
  settings: Record<string, unknown> | null | undefined,
  key: SettingKey
): string {
  return readEnum(settings, key, true);
}

/** A stored JSON value (a JSON string, or the object itself), or the default. */
export function settingJson<T>(
  settings: Record<string, unknown> | null | undefined,
  key: SettingKey
): T {
  const raw = settings?.[key];
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = raw.trim() ? JSON.parse(raw) : undefined;
    } catch {
      value = undefined;
    }
  }
  if (value === undefined || value === null) {
    // A copy: the registry's array or object is shared by every reader.
    value = JSON.parse(JSON.stringify(settingDefault(key) ?? null));
  }
  return value as T;
}
