/**
 * The named download policies a push resolves to.
 *
 * The stored value is the `downloadProfiles` setting: one JSON array of
 * records. The built-in "default" starts empty and becomes a record once the
 * reader edits it. The backend resolves the same way; this side only decides
 * what the settings dialog and the push dialog show and send.
 */
import { settingJson, settingValue } from "@/config/settings-registry";
import { downloaderSpec } from "./downloaders";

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
  /**
   * Push only: no scan, metadata or generate. Such a policy carries no
   * mapping and no import actions, so a download cannot be half-importable.
   */
  downloadOnly: boolean;
  /** Downloader path prefix → Stash path prefix. */
  pathFrom: string;
  pathTo: string;
  /** Whether a connection test probes this mapping's paths. */
  probe: boolean;
  /** The Stash groups and Stash tags an import adds; existing ones only. */
  groupIds: string[];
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
function normaliseProfile(raw: unknown): DownloadProfile | null {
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
  const pathFrom = text(data.pathFrom);
  const pathTo = text(data.pathTo);
  // A record written before the list change holds one group id.
  const legacyGroup = text(data.groupId);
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
    // A record written before the switch imported only when it carried a
    // mapping; an empty pair was the old push-only state.
    downloadOnly:
      "downloadOnly" in data
        ? flag(data.downloadOnly, false)
        : !(pathFrom && pathTo),
    pathFrom,
    pathTo,
    probe: flag(data.probe, true),
    groupIds: Array.isArray(data.groupIds)
      ? list(data.groupIds)
      : legacyGroup
        ? [legacyGroup]
        : [],
    tagIds: list(data.tagIds),
    sources: list(data.sources).map((endpoint) => endpoint.toLowerCase()),
  };
}

export function storedDownloadProfiles(
  settings: Record<string, unknown> | null
): DownloadProfile[] {
  const data = settingJson<unknown>(settings, "downloadProfiles");
  if (!Array.isArray(data)) return [];
  return data
    .map(normaliseProfile)
    .filter((profile): profile is DownloadProfile => profile !== null);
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
  return builtinProfileFor(providerOf(settings));
}

/** The empty fallback policy for one provider, or null when unknown. */
function builtinProfileFor(provider: string): DownloadProfile | null {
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
    // The derived default has no mapping, so it can only push; importing
    // starts by configuring it and passing the mapping test.
    downloadOnly: true,
    pathFrom: "",
    pathTo: "",
    probe: true,
    groupIds: [],
    tagIds: [],
    sources: [],
  };
}

/**
 * Every policy, the default first.
 *
 * The default is stored like any other policy once it has been edited; until
 * then the empty fallback is what an unclaimed source uses.
 */
export function downloadProfiles(
  settings: Record<string, unknown> | null,
  providerOverride?: string
): DownloadProfile[] {
  const provider = providerOverride ?? providerOf(settings);
  if (!downloaderSpec(provider)) return [];
  const stored = storedDownloadProfiles(settings).filter(
    (profile) => profile.provider === provider
  );
  const saved = stored.find((profile) => profile.id === BUILTIN_ID);
  const base = saved
    ? { ...saved, builtin: true }
    : builtinProfileFor(provider);
  if (!base) return [];
  return [base, ...stored.filter((profile) => profile.id !== BUILTIN_ID)];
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
    downloadOnly: profile.downloadOnly,
    pathFrom: profile.pathFrom,
    pathTo: profile.pathTo,
    probe: profile.probe,
    groupIds: profile.groupIds,
    tagIds: profile.tagIds,
    sources: profile.sources,
  };
}

/** The policy one push uses, and why: manual, source or default. */
export function resolveDownloadProfile(
  settings: Record<string, unknown> | null,
  endpoint: string,
  chosenId?: string,
  providerOverride?: string
): {
  profile: DownloadProfile | null;
  reason: "manual" | "source" | "default";
} {
  const all = downloadProfiles(settings, providerOverride);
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
