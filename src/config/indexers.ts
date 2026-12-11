/**
 * The indexer providers the settings can name, as one descriptor each.
 *
 * The backend has the same table (`backend/services/indexer/`): the id,
 * the URL/key setting keys, whether the key is required, whether the provider
 * has a site list, and whether it speaks Torznab or its own API. A new
 * provider is one entry here and one module there; the settings page, the
 * status row and the search panel read this instead of spelling "jackett" or
 * "prowlarr" at each call site.
 */
import type { SettingKey } from "./settings-registry";

interface IndexerSpec {
  id: string;
  name: string;
  urlKey: SettingKey;
  keyKey: SettingKey;
  /** A generic Torznab endpoint may be keyless; Jackett may not. */
  keyRequired: boolean;
  /** Whether the provider has its own site list (a picker) or one endpoint. */
  hasSites: boolean;
  /** How the backend talks to it; the panel only needs it for wording. */
  serve: "torznab" | "api";
}

const JACKETT: IndexerSpec = {
  id: "jackett",
  name: "Jackett",
  urlKey: "jackettUrl",
  keyKey: "jackettApiKey",
  keyRequired: true,
  hasSites: true,
  serve: "torznab",
};

const PROWLARR: IndexerSpec = {
  id: "prowlarr",
  name: "Prowlarr",
  urlKey: "prowlarrUrl",
  keyKey: "prowlarrApiKey",
  keyRequired: false,
  hasSites: true,
  serve: "api",
};

const TORZNAB: IndexerSpec = {
  id: "torznab",
  name: "Torznab",
  urlKey: "torznabUrl",
  keyKey: "torznabApiKey",
  keyRequired: false,
  hasSites: false,
  serve: "torznab",
};

export const INDEXER_SPECS: readonly IndexerSpec[] = [
  JACKETT,
  PROWLARR,
  TORZNAB,
];

export const INDEXER_IDS: readonly string[] = INDEXER_SPECS.map(
  (spec) => spec.id
);

function indexerKey(id: unknown): string {
  return String(id ?? "")
    .trim()
    .toLowerCase();
}

export function indexerSpec(id: unknown): IndexerSpec | undefined {
  const key = indexerKey(id);
  return INDEXER_SPECS.find((spec) => spec.id === key);
}

/**
 * The provider descriptor; an absent id is the pre-Prowlarr default.
 *
 * A present but unknown id is an error, as it is on the backend
 * (`indexer.specs.spec`): reading another provider's keys would speak the
 * wrong protocol and hide the cause.
 */
export function indexerSpecStrict(id: unknown): IndexerSpec {
  const spec = indexerSpec(id);
  if (spec) return spec;
  const key = indexerKey(id);
  if (!key) return JACKETT;
  throw new Error(`unknown indexer: ${key}`);
}

/** The `(url, key)` pair of one indexer; absent is Jackett, unknown errors. */
export function indexerKeys(type: string): {
  url: SettingKey;
  key: SettingKey;
} {
  const spec = indexerSpecStrict(type);
  return { url: spec.urlKey, key: spec.keyKey };
}
