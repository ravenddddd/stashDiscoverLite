import {
  resetPageDatasets,
  setPageDataset,
  usePageStore,
} from "@/features/core/state";

export {
  resetPageDatasets,
  resetPageStore,
  setPageBoxes,
  setPageDataset,
  setPageNavigation,
  setPageQuery,
  setPageSlices,
} from "@/features/core/state";

/** A read-only flattened snapshot of the page store for test assertions. */
export function pageSnapshot() {
  const { navigation, query, datasets, sources } = usePageStore.getState();
  const d: Record<string, unknown> = {};
  const err: Record<string, unknown> = {};
  const loading: Record<string, boolean> = {};
  const refreshing: Record<string, boolean> = {};
  for (const [key, entry] of Object.entries(datasets)) {
    if (entry.data !== undefined) d[key] = entry.data;
    if (entry.error !== undefined) err[key] = entry.error;
    loading[key] = entry.loading;
    refreshing[key] = entry.refreshing;
  }
  return {
    ...navigation,
    ...query,
    boxes: sources.boxes,
    d,
    err,
    loading,
    refreshing,
  };
}

export function seedPageDatasets(data: Record<string, unknown>): void {
  resetPageDatasets();
  for (const [key, value] of Object.entries(data)) {
    setPageDataset(key, { data: value, loading: false, refreshing: false });
  }
}

function seedPageField(
  field: "error" | "loading" | "refreshing",
  values: Record<string, unknown>,
  fallback: unknown
): void {
  const datasets = usePageStore.getState().datasets;
  const keys = new Set([...Object.keys(datasets), ...Object.keys(values)]);
  for (const key of keys) {
    setPageDataset(key, {
      [field]: key in values ? values[key] : fallback,
    });
  }
}

export function seedPageErrors(errors: Record<string, unknown>): void {
  seedPageField("error", errors, undefined);
}

export function seedPageLoading(flags: Record<string, boolean>): void {
  seedPageField("loading", flags, false);
}

export function seedPageRefreshing(flags: Record<string, boolean>): void {
  seedPageField("refreshing", flags, false);
}
