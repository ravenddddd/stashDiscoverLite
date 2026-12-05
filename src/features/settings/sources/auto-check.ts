/**
 * Whether an integration's connection is allowed to check itself.
 *
 * qBittorrent's WebUI bans an IP after repeated failed logins, so an automatic
 * check against a wrong credential is an attack on the reader's own access.
 * The policy is a manual-reset breaker: a connection test is always the
 * reader's click, a successful test arms the automatic check, and any failure
 * disarms it until the next manual success. Jackett has no ban risk, but it
 * uses the same shape so the two switch rows read alike.
 *
 * The state lives in the plugin settings map (Stash's configuration, not the
 * plugin's SQLite) under one key per integration. It carries a fingerprint of
 * the values it was armed for: editing any of them changes the fingerprint,
 * which pauses the automatic check without a write on every keystroke.
 */

/** Stash's `configurePlugin` replaces the whole map, so writes are serialized. */
import { writePluginSetting } from "@/config/plugin-settings";

/** `qbAutoCheck`, `jackettAutoCheck`: one key per integration. */
export function autoCheckKey(id: string): string {
  return `${id}AutoCheck`;
}

export interface AutoCheckState {
  armed: boolean;
  /** The fingerprint the state was written for. */
  config: string;
  at: number;
}

/**
 * A change detector, not a secret: the values already live in the same
 * settings map, and a cryptographic digest would need a secure context (the
 * NAS is plain HTTP). FNV-1a over the joined parts is enough.
 */
export function autoFingerprint(parts: readonly string[]): string {
  const text = parts.join("\n");
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** The values an indexer's check depends on, in the row's order. */
export function indexerFingerprintParts(
  type: string,
  url: string,
  apiKey: string
): string[] {
  return [type, url, apiKey];
}

/**
 * The values a downloader's check depends on, in one order. The row and the
 * settings dialog both arm the same breaker, so they must hash the same list.
 */
export function downloaderFingerprintParts(
  type: string,
  url: string,
  username: string,
  password: string,
  authMode?: string,
  token?: string
): string[] {
  const parts = [type, url, username, password];
  if (authMode) parts.push(authMode);
  if (token) parts.push(token);
  return parts;
}

/** The stored state, or null when the key is absent or malformed. */
export function readAutoCheck(
  settings: Record<string, unknown> | null | undefined,
  key: string
): AutoCheckState | null {
  const raw = settings?.[key];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  return {
    armed: value.armed === true,
    config: typeof value.config === "string" ? value.config : "",
    at:
      typeof value.at === "number" && Number.isFinite(value.at) ? value.at : 0,
  };
}

/** Armed for this configuration: the automatic check may run. */
export function isAutoArmed(
  settings: Record<string, unknown> | null | undefined,
  key: string,
  fingerprint: string
): boolean {
  const state = readAutoCheck(settings, key);
  return state?.armed === true && state.config === fingerprint;
}

let queue: Promise<void> = Promise.resolve();

/**
 * Write one integration's state, one write at a time. `writePluginSetting`
 * reads the whole map before writing it back; two overlapping calls could
 * drop a key.
 */
export function setAutoArmed(
  key: string,
  armed: boolean,
  config: string
): Promise<void> {
  const state: AutoCheckState = { armed, config, at: Date.now() };
  const task = (): Promise<void> => writePluginSetting(key, state);
  queue = queue.then(task, task);
  return queue;
}
