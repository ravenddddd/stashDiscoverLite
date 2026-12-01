/**
 * The named download policies a push resolves to.
 *
 * The stored value is the `downloadProfiles` setting: one JSON array of
 * records. The built-in "default" is not stored — it is derived from the old
 * per-provider import-path pair, so an install that predates policies keeps
 * its mapping. The backend resolves the same way; this side only decides what
 * the settings dialog and the push dialog show and send.
 */
import {
  settingJson,
  settingText,
  settingValue,
} from "@/config/settings-registry";
import { DOWNLOADER_IDS, downloaderSpec } from "./downloaders";

export const BUILTIN_ID = "default";

export interface DownloadProfile {
  id: string;
  name: string;
  builtin: boolean;
  /** The downloader this policy belongs to; the lists never mix. */
  provider: string;
  /** qB classification; the download path comes from it (autoTMM is on). */
  category: string;
  /** Transmission's base directory; empty falls back to its session default. */
  downloadDir: string;
  /** Free qB tags, comma separated; they do not change behaviour. */
  tags: string;
  startNow: boolean;
  sequential: boolean;
  firstLast: boolean;
  /** Downloader path prefix → Stash path prefix. */
  pathFrom: string;
  pathTo: string;
  /** The Stash group and Stash tags an import adds; existing ones only. */
  groupId: string;
  groupName: string;
  tagIds: string[];
  /** The sources this policy owns; lowercase endpoints. */
  sources: string[];
}

function text(value: unknown): string {
  return String(value ?? "").trim();
}

function flag(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  const raw = text(value).toLowerCase();
  if (!raw) return fallback;
  return raw === "true" || raw === "1" || raw === "yes" || raw === "on";
}

function list(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(text).filter(Boolean);
}

/** One stored record, every field defaulted; null when unusable. */
export function normaliseProfile(raw: unknown): DownloadProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const name = text(data.name);
  const id = text(data.id) || name;
  if (!id || !name) return null;
  const provider = text(data.provider).toLowerCase();
  if (!downloaderSpec(provider)) {
    // A record with no provider or one this build does not know belongs to
    // no list; keeping it would only resurface under the wrong downloader.
    console.warn(
      `[SDL] dropping a download policy with provider: ${provider || "(none)"}`
    );
    return null;
  }
  return {
    id,
    name,
    builtin: data.builtin === true,
    provider,
    category: text(data.category),
    downloadDir: text(data.downloadDir),
    tags: text(data.tags),
    startNow: flag(data.startNow, true),
    sequential: flag(data.sequential, false),
    firstLast: flag(data.firstLast, false),
    pathFrom: text(data.pathFrom),
    pathTo: text(data.pathTo),
    groupId: text(data.groupId),
    groupName: text(data.groupName),
    tagIds: list(data.tagIds),
    sources: list(data.sources).map((endpoint) => endpoint.toLowerCase()),
  };
}

export function storedDownloadProfiles(
  settings: Record<string, unknown> | null
): DownloadProfile[] {
  const raw = settingText(settings, "downloadProfiles");
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data
      .map(normaliseProfile)
      .filter((profile): profile is DownloadProfile => profile !== null);
  } catch {
    return [];
  }
}

/** The stored provider id; empty when the reader never chose one. */
export function providerOf(settings: Record<string, unknown> | null): string {
  // The raw stored value: the registry default is a UI seed, not a provider.
  return String(settingValue(settings, "downloaderType") ?? "")
    .trim()
    .toLowerCase();
}

/** The empty fallback policy for one known provider, or null without one. */
export function builtinProfile(
  settings: Record<string, unknown> | null
): DownloadProfile | null {
  const provider = providerOf(settings);
  if (!downloaderSpec(provider)) return null;
  return {
    id: BUILTIN_ID,
    name: "Default",
    builtin: true,
    provider,
    category: "",
    downloadDir: "",
    tags: "",
    startNow: true,
    sequential: false,
    firstLast: false,
    pathFrom: "",
    pathTo: "",
    groupId: "",
    groupName: "",
    tagIds: [],
    sources: [],
  };
}

/**
 * Every policy, the default first.
 *
 * The default is stored like any other policy once it has been edited; before
 * that it is derived from the old import-path pair, so an install that
 * predates policies keeps its mapping.
 */
export function downloadProfiles(
  settings: Record<string, unknown> | null
): DownloadProfile[] {
  const provider = providerOf(settings);
  if (!downloaderSpec(provider)) return [];
  const stored = storedDownloadProfiles(settings).filter(
    (profile) => profile.provider === provider
  );
  const saved = stored.find((profile) => profile.id === BUILTIN_ID);
  const base = saved ? { ...saved, builtin: true } : builtinProfile(settings);
  if (!base) return [];
  return [base, ...stored.filter((profile) => profile.id !== BUILTIN_ID)];
}

/**
 * Whether the push button shows its policy arrow, for one downloader.
 *
 * Stored as a map so the two downloaders keep their own answer; a value from
 * before it was a map (a bare true/false) applies to both.
 */
export function showChooserFor(
  settings: Record<string, unknown> | null,
  provider: string
): boolean {
  const raw = settingJson<unknown>(settings, "downloadShowChooser");
  if (raw && typeof raw === "object") {
    const value = (raw as Record<string, unknown>)[provider];
    if (typeof value === "boolean") return value;
    if (typeof value === "string") return value.trim().toLowerCase() === "true";
    return true;
  }
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") {
    const text = raw.trim().toLowerCase();
    if (text) return text === "true" || text === "1" || text === "on";
  }
  return true;
}

/** The same map with one downloader's answer replaced. */
export function withShowChooser(
  settings: Record<string, unknown> | null,
  provider: string,
  on: boolean
): Record<string, boolean> {
  const raw = settingJson<unknown>(settings, "downloadShowChooser");
  // Seed every known provider from the current answer (a legacy bare boolean
  // applied to both), then replace the one being edited.
  const map: Record<string, boolean> =
    raw && typeof raw === "object"
      ? { ...(raw as Record<string, boolean>) }
      : Object.fromEntries(
          DOWNLOADER_IDS.map((id) => [id, showChooserFor(settings, id)])
        );
  map[provider] = on;
  return map;
}

/** One policy as the JSON setting stores it. */
export function profileRecord(
  profile: DownloadProfile
): Record<string, unknown> {
  return {
    id: profile.id,
    name: profile.name,
    builtin: profile.builtin,
    provider: profile.provider,
    category: profile.category,
    downloadDir: profile.downloadDir,
    tags: profile.tags,
    startNow: profile.startNow,
    sequential: profile.sequential,
    firstLast: profile.firstLast,
    pathFrom: profile.pathFrom,
    pathTo: profile.pathTo,
    groupId: profile.groupId,
    groupName: profile.groupName,
    tagIds: profile.tagIds,
    sources: profile.sources,
  };
}

/** The policy one push uses, and why: manual, source or default. */
export function resolveDownloadProfile(
  settings: Record<string, unknown> | null,
  endpoint: string,
  chosenId?: string
): {
  profile: DownloadProfile | null;
  reason: "manual" | "source" | "default";
} {
  const all = downloadProfiles(settings);
  if (!all.length) return { profile: null, reason: "default" };
  if (chosenId) {
    const chosen = all.find((profile) => profile.id === chosenId);
    if (chosen) return { profile: chosen, reason: "manual" };
  }
  const wanted = text(endpoint).toLowerCase();
  if (wanted) {
    const owner = all.find(
      (profile) => !profile.builtin && profile.sources.includes(wanted)
    );
    if (owner) return { profile: owner, reason: "source" };
  }
  return { profile: all[0] as DownloadProfile, reason: "default" };
}

/** The policy's own tags, without the machine tag the push may add. */
export function profileTags(profile: DownloadProfile): string[] {
  return profile.tags
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}
