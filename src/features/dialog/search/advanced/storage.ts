/**
 * The stored shape of the scene dialog's advanced search options.
 *
 * Two declared settings hold everything:
 *
 * - `searchAdvanced` is keyed by source endpoint and then by indexer provider,
 *   because a site id means different things to Jackett (a slug such as
 *   `nyaasi`) and to Prowlarr (a number). Each source also names the query
 *   kind its searches start on.
 * - `searchPrefs` holds the reader's habits — the filters that only change
 *   what is shown, the sort, the page size and the hidden columns — which do
 *   not depend on the source.
 *
 * Writes merge into the latest settings map (see `writePluginSettings`): the
 * panel only owns one source's slice and the prefs, never the whole map.
 */
import { writePluginSettingsMerged } from "@/config/plugin-settings";
import { settingJson } from "@/config/settings-registry";
import type { SearchKind } from "../query";
import {
  defaultAdvanced,
  isSortKey,
  PAGE_SIZES,
  type SearchAdvanced,
  type SortDirection,
} from "./model";
import { isHideableColumn, type ColumnKey } from "./columns";

export type IndexerProvider = string;

export interface ProviderSlice {
  indexers: string[];
  categories: string[];
}

/** The kind a search starts on when the source has not picked one. */
export const DEFAULT_QUERY_KIND: SearchKind = "title";

/** One source's options: one slice per provider, and its starting query kind. */
export interface SourceAdvanced {
  defaultKind: SearchKind;
  providers: Record<string, ProviderSlice>;
}

export interface SearchPrefs {
  onlyFree: boolean;
  onlyAlive: boolean;
  sortKey: SearchAdvanced["sortKey"];
  sortDirection: SortDirection;
  pageSize: number;
  hiddenColumns: ColumnKey[];
}

/** A source endpoint as a key: no case, no trailing slash. */
export function sourceKeyOf(endpoint: string | null | undefined): string {
  return String(endpoint ?? "")
    .trim()
    .toLowerCase()
    .replace(/\/+$/, "");
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function sliceOf(value: unknown): ProviderSlice {
  const raw = (value ?? {}) as Partial<ProviderSlice>;
  return {
    indexers: strings(raw.indexers),
    categories: strings(raw.categories),
  };
}

function kindOf(value: unknown): SearchKind {
  return value === "code" || value === "date" || value === "title"
    ? value
    : DEFAULT_QUERY_KIND;
}

function sourceOf(value: unknown): SourceAdvanced {
  const raw = (value ?? {}) as Partial<SourceAdvanced>;
  const providers: Record<string, ProviderSlice> = {};
  const stored = raw.providers;
  if (stored && typeof stored === "object" && !Array.isArray(stored)) {
    for (const [id, slice] of Object.entries(
      stored as Record<string, unknown>
    )) {
      const key = String(id).trim().toLowerCase();
      if (key) providers[key] = sliceOf(slice);
    }
  }
  return { defaultKind: kindOf(raw.defaultKind), providers };
}

/** The stored source map, with anything malformed read as its default. */
export function parseSources(raw: unknown): Record<string, SourceAdvanced> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, SourceAdvanced> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const source = sourceKeyOf(key);
    if (source) out[source] = sourceOf(value);
  }
  return out;
}

/** The stored reader prefs, with anything malformed read as its default. */
export function parsePrefs(raw: unknown): SearchPrefs {
  const defaults = defaultAdvanced();
  const data =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const pageSize = Number(data.pageSize);
  return {
    onlyFree: data.onlyFree === true,
    onlyAlive: data.onlyAlive === true,
    sortKey: isSortKey(data.sortKey) ? data.sortKey : defaults.sortKey,
    sortDirection: data.sortDirection === "asc" ? "asc" : "desc",
    pageSize: PAGE_SIZES.includes(pageSize) ? pageSize : defaults.pageSize,
    hiddenColumns: Array.isArray(data.hiddenColumns)
      ? data.hiddenColumns.filter(isHideableColumn)
      : [],
  };
}

/** One source's options, or the defaults when it has none. */
export function readSource(
  settings: Record<string, unknown> | null | undefined,
  endpoint: string | null | undefined
): SourceAdvanced {
  const key = sourceKeyOf(endpoint);
  const sources = parseSources(settingJson(settings, "searchAdvanced"));
  return (key && sources[key]) || sourceOf(null);
}

export function readPrefs(
  settings: Record<string, unknown> | null | undefined
): SearchPrefs {
  return parsePrefs(settingJson(settings, "searchPrefs"));
}

/** The query kind this source starts a search on. */
export function readDefaultKind(
  settings: Record<string, unknown> | null | undefined,
  endpoint: string | null | undefined
): SearchKind {
  return readSource(settings, endpoint).defaultKind;
}

/**
 * Names the kind this source starts a search on.
 *
 * The write only owns that one field: the source's provider slices and every
 * other source stay as they were. An endpoint-less scene has nothing to key
 * by, so nothing is written.
 */
export async function saveDefaultKind(
  endpoint: string,
  kind: SearchKind
): Promise<void> {
  const key = sourceKeyOf(endpoint);
  if (!key) return;
  const write = (): Promise<void> =>
    writePluginSettingsMerged((current) => {
      const sources = parseSources(settingJson(current, "searchAdvanced"));
      sources[key] = {
        ...(sources[key] ?? sourceOf(null)),
        defaultKind: kind,
      };
      return { searchAdvanced: JSON.stringify(sources) };
    });
  try {
    await write();
  } catch {
    try {
      await write();
    } catch {
      // Best effort, like the advanced options: the panel's state is enough.
    }
  }
}

/** The in-memory options the panel draws, from one source and the prefs. */
export function advancedFor(
  source: SourceAdvanced,
  prefs: SearchPrefs,
  provider: IndexerProvider
): SearchAdvanced {
  const slice = source.providers[provider] ?? { indexers: [], categories: [] };
  return {
    categories: [...slice.categories],
    indexers: [...slice.indexers],
    onlyFree: prefs.onlyFree,
    onlyAlive: prefs.onlyAlive,
    sortKey: prefs.sortKey,
    sortDirection: prefs.sortDirection,
    pageSize: prefs.pageSize,
  };
}

function nextSource(
  current: SourceAdvanced,
  provider: IndexerProvider,
  advanced: SearchAdvanced
): SourceAdvanced {
  return {
    ...current,
    providers: {
      ...current.providers,
      [provider]: {
        indexers: [...advanced.indexers],
        categories: [...advanced.categories],
      },
    },
  };
}

/**
 * The selected ids the provider's site list still has, in the stored order.
 *
 * Ids come from the other provider after a switch, or from a site the reader
 * removed; neither belongs in a request to this one.
 */
export function pruneIndexers(
  selected: readonly string[],
  sites: ReadonlyArray<{ id: string }>
): string[] {
  const known = new Set(sites.map((site) => site.id));
  return selected.filter((id) => known.has(id));
}

async function persist(
  endpoint: string,
  provider: IndexerProvider,
  advanced: SearchAdvanced,
  hiddenColumns: ColumnKey[]
): Promise<void> {
  const key = sourceKeyOf(endpoint);
  // The mutator runs inside the settings write queue: another source's save
  // that is already queued is part of `current`, not something this write
  // overwrites with a snapshot read before the queue.
  await writePluginSettingsMerged((current) => {
    const patch: Record<string, unknown> = {};
    if (key) {
      const sources = parseSources(settingJson(current, "searchAdvanced"));
      sources[key] = nextSource(
        sources[key] ?? sourceOf(null),
        provider,
        advanced
      );
      patch.searchAdvanced = JSON.stringify(sources);
    }
    const storedPrefs = settingJson<unknown>(current, "searchPrefs");
    patch.searchPrefs = JSON.stringify({
      // Keep whatever another reader stored under this key; only the fields
      // this panel owns are rewritten.
      ...(storedPrefs &&
      typeof storedPrefs === "object" &&
      !Array.isArray(storedPrefs)
        ? (storedPrefs as Record<string, unknown>)
        : {}),
      onlyFree: advanced.onlyFree,
      onlyAlive: advanced.onlyAlive,
      sortKey: advanced.sortKey,
      sortDirection: advanced.sortDirection,
      pageSize: advanced.pageSize,
      hiddenColumns: [...hiddenColumns],
    } satisfies SearchPrefs);
    return patch;
  });
}

/**
 * Writes the panel's state. An endpoint-less scene has nothing to key by, so
 * only the prefs are kept; a failure retries once and then gives up (the
 * options still apply for this panel).
 */
export async function saveAdvancedState(
  endpoint: string,
  provider: IndexerProvider,
  advanced: SearchAdvanced,
  hiddenColumns: ColumnKey[]
): Promise<void> {
  try {
    await persist(endpoint, provider, advanced, hiddenColumns);
  } catch {
    try {
      await persist(endpoint, provider, advanced, hiddenColumns);
    } catch {
      // Persistence is best effort; the panel's own state stays correct.
    }
  }
}
