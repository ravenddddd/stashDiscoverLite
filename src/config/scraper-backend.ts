/**
 * The Stash host's scraper connectivity, kept in the plugin settings.
 *
 * This is a fact about the server's route, not a reading preference, so it is
 * shared by every reader and survives a browser session. The chain asks once
 * for each host it has never checked and keeps the answer until the reader
 * presses the connection test; the stored time lets the page say how old the
 * answer is instead of presenting a stale value as current.
 *
 * The value is one JSON string under `scraperBackend`, the same shape the
 * sources setting uses; the plugin settings map itself is flat.
 */
import { readPluginSettings, writePluginSetting } from "./plugin-settings";

export interface BackendRecord {
  ok: boolean;
  status?: number;
  /** The probe's own words when the connection failed; empty when it had none. */
  detail?: string;
  /** When the Stash host last answered; 0 when an old record has no time. */
  at: number;
}

export type BackendRecords = Record<string, BackendRecord>;

export const SCRAPER_BACKEND_KEY = "scraperBackend";

/** Parses the stored JSON, dropping entries that are not recognisable. */
export function parseBackendRecords(
  settings: Record<string, unknown>
): BackendRecords {
  const raw = settings[SCRAPER_BACKEND_KEY];
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return {};
    const out: BackendRecords = {};
    for (const [host, value] of Object.entries(data)) {
      if (!value || typeof value !== "object") continue;
      const entry = value as Partial<BackendRecord>;
      const status = Number(entry.status);
      const detail =
        typeof entry.detail === "string" ? entry.detail.trim() : "";
      out[host] = {
        ok: entry.ok === true,
        status: Number.isFinite(status) ? status : undefined,
        detail: detail || undefined,
        at: Number(entry.at) || 0,
      };
    }
    return out;
  } catch {
    return {};
  }
}

/** The stored answers; a failed read is "nothing checked yet". */
export async function readBackendRecords(): Promise<BackendRecords> {
  try {
    return parseBackendRecords(await readPluginSettings());
  } catch {
    return {};
  }
}

/** Replaces the stored map. A failed write leaves the previous one in place. */
export async function saveBackendRecords(
  records: BackendRecords
): Promise<void> {
  await writePluginSetting(SCRAPER_BACKEND_KEY, JSON.stringify(records));
}
