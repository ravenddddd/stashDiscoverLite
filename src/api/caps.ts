/**
 * The categories each indexer understands.
 *
 * Jackett answers `t=caps` per indexer; Prowlarr answers the same ids from its
 * indexer list. Either way the list includes ids outside the standard Newznab
 * range (M-Team has 100401 among others). The panel asks only for the sites
 * the user selected and caches an answer for the page's lifetime.
 */
import { runPluginOp } from "./plugin-op";

export interface CategoryOption {
  id: string;
  name: string;
}

const cache = new Map<string, CategoryOption[]>();

/** Drops the session cache. Tests use it to keep cases independent. */
export function resetIndexerCaps(): void {
  cache.clear();
}

function parseCategories(value: unknown): CategoryOption[] {
  if (!Array.isArray(value)) return [];
  const out: CategoryOption[] = [];
  for (const item of value) {
    const candidate = item as Partial<CategoryOption> | null;
    if (
      !candidate ||
      typeof candidate.id !== "string" ||
      typeof candidate.name !== "string" ||
      !candidate.id
    ) {
      continue;
    }
    out.push({ id: candidate.id, name: candidate.name });
  }
  return out;
}

/**
 * The categories for every requested site, keyed by indexer id. Sites whose
 * answer was empty are asked again on the next call: the indexer may have been
 * starting up, and an empty list is not worth remembering.
 *
 * The provider is part of the key: a site id means nothing to the other
 * provider, and the panel can switch providers for one search.
 */
export async function indexerCaps(
  indexerIds: string[],
  provider: string
): Promise<Record<string, CategoryOption[]>> {
  const keyOf = (id: string): string =>
    `${String(provider || "")
      .trim()
      .toLowerCase()}|${id}`;
  const missing = indexerIds.filter((id) => !cache.has(keyOf(id)));
  if (missing.length) {
    let answers: Record<string, unknown> = {};
    try {
      const result = await runPluginOp<{ caps?: unknown }>({
        mode: "caps",
        indexers: missing,
        provider,
      });
      if (result?.caps && typeof result.caps === "object") {
        answers = result.caps as Record<string, unknown>;
      }
    } catch {
      // Leave the cache untouched; the next open tries again.
    }
    for (const id of missing) {
      const categories = parseCategories(answers[id]);
      if (categories.length) cache.set(keyOf(id), categories);
    }
  }

  const out: Record<string, CategoryOption[]> = {};
  for (const id of indexerIds) {
    out[id] = cache.get(keyOf(id)) ?? [];
  }
  return out;
}
