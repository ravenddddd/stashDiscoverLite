/**
 * The catalogs the advanced panel offers: the provider's sites and their caps.
 *
 * Fetched as soon as the search bar exists, not when the panel is first opened:
 * waiting until then made the first open flash. Caps belong to the provider's
 * ids, so a switch starts from nothing, and a selection the new list does not
 * have is pruned once that list is in hand.
 */
import { type CategoryOption, indexerCaps } from "@/api/caps";
import { indexerSites } from "@/api/indexers";
import { indexerSpec } from "@/config/indexers";
import { React } from "@/ui/react";
import { STANDARD_CATEGORIES } from "@/data/newznab-categories";
import { type IndexerOption } from "./panel";
import { isXxxOnly, type SearchAdvanced } from "./model";
import { pruneIndexers } from "./storage";
import { type SearchResults } from "../state";

export function useSearchCatalog(input: {
  showBar: boolean;
  indexerEnabled: boolean;
  provider: string;
  advanced: SearchAdvanced;
  results: SearchResults | null;
  updateAdvanced(next: SearchAdvanced): void;
}): {
  indexerOptions: IndexerOption[];
  categoryOptions: CategoryOption[];
  indexersLoading: boolean;
  capsLoading: boolean;
} {
  const {
    showBar,
    indexerEnabled,
    provider,
    advanced,
    results,
    updateAdvanced,
  } = input;
  const [remoteIndexers, setRemoteIndexers] = React.useState<
    IndexerOption[] | null
  >(null);
  const [caps, setCaps] = React.useState<Record<string, CategoryOption[]>>({});
  // The site list whose caps are already in `caps`; readiness has to be part
  // of the render state, or the prune effect runs one commit too early.
  const [capsLoadedKey, setCapsLoadedKey] = React.useState("");

  React.useEffect(() => {
    if (!showBar || !indexerEnabled) return;
    let live = true;
    // Another provider has another site list; the old one is not a fallback.
    setRemoteIndexers(null);
    indexerSites(provider).then((list) => {
      if (live) setRemoteIndexers(list);
    });
    return () => {
      live = false;
    };
  }, [showBar, indexerEnabled, provider]);

  // A site from another provider (or one the indexer no longer has) would
  // make the request fail; the list that just arrived is the authority.
  React.useEffect(() => {
    if (!remoteIndexers?.length || !advanced.indexers.length) return;
    const kept = pruneIndexers(advanced.indexers, remoteIndexers);
    if (kept.length !== advanced.indexers.length) {
      updateAdvanced({ ...advanced, indexers: kept });
    }
    // The stored selection is the only input; re-running on the prune it
    // just made would loop.
  }, [remoteIndexers]);

  // Caps belong to the provider's ids; a switch starts from nothing.
  React.useEffect(() => {
    setCaps({});
    setCapsLoadedKey("");
  }, [provider]);

  const indexerOptions: IndexerOption[] = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const indexer of remoteIndexers ?? []) {
      seen.set(indexer.id, indexer.name);
    }
    for (const item of results?.items ?? []) {
      const id = String(item.indexer_id || item.indexer || "");
      if (!id || seen.has(id)) continue;
      seen.set(id, String(item.indexer || id));
    }
    return [...seen].map(([id, name]) => ({ id, name }));
  }, [results, remoteIndexers]);

  // Sites decide which categories exist: the union of the selected sites'
  // caps, or Newznab's standard list when the provider has no sites and no
  // caps answer. A provider without a site list asks for its one implicit
  // site, keyed by "".
  const providerSpec = indexerSpec(provider);
  const capIds = React.useMemo(
    () =>
      advanced.indexers.length
        ? advanced.indexers
        : providerSpec && !providerSpec.hasSites
          ? [""]
          : [],
    [advanced.indexers, providerSpec]
  );
  const indexerKey = capIds.join(",");

  React.useEffect(() => {
    if (!showBar || !capIds.length) return;
    let live = true;
    indexerCaps(capIds, provider).then((next) => {
      if (!live) return;
      setCaps((previous) => ({ ...previous, ...next }));
      setCapsLoadedKey(capIds.join(","));
    });
    return () => {
      live = false;
    };
  }, [indexerKey, showBar, provider]);

  const capsLoading = capIds.length > 0 && capsLoadedKey !== indexerKey;

  const allCategories = React.useMemo(() => {
    if (!advanced.indexers.length) {
      // A provider without sites still has its own caps under the empty id.
      if (providerSpec && !providerSpec.hasSites) {
        return caps[""]?.length ? caps[""] : STANDARD_CATEGORIES;
      }
      return STANDARD_CATEGORIES;
    }
    const seen = new Map<string, CategoryOption>();
    for (const id of advanced.indexers) {
      for (const category of caps[id] ?? []) {
        if (!seen.has(category.id)) seen.set(category.id, category);
      }
    }
    return [...seen.values()];
  }, [advanced.indexers, caps, providerSpec]);

  // The XXX shortcut is the selection itself: when every chosen category is a
  // 60xx one, the picker narrows to those ids. It narrows only when the list
  // has any 60xx id to show — a stored selection from another site must not
  // empty the picker; the prune below then clears it.
  const xxxOnly = React.useMemo(
    () =>
      isXxxOnly(advanced.categories) &&
      allCategories.some((category) => category.id.startsWith("60")),
    [advanced.categories, allCategories]
  );

  // The XXX shortcut narrows the picker itself: other categories are hidden,
  // not filtered out of the results.
  const categoryOptions = React.useMemo(
    () =>
      xxxOnly
        ? allCategories.filter((category) => category.id.startsWith("60"))
        : allCategories,
    [allCategories, xxxOnly]
  );

  // A category that the current sites do not list would filter invisibly.
  // Pruning waits until the caps of this exact site list are in hand, so a
  // site switch does not drop choices that are about to arrive.
  React.useEffect(() => {
    if (capsLoading) return;
    const allowed = new Set(categoryOptions.map((category) => category.id));
    const kept = advanced.categories.filter((id) => allowed.has(id));
    if (kept.length !== advanced.categories.length) {
      updateAdvanced({ ...advanced, categories: kept });
    }
  }, [capsLoading, categoryOptions]);

  return {
    indexerOptions,
    categoryOptions,
    indexersLoading: remoteIndexers === null,
    capsLoading,
  };
}
