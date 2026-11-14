import { discoverBridge } from "@/stores/discover-bridge";

/** `SelectSetting` from Stash: a `Form.Control` rendered as a select. */
export function reloadDatasets(): void {
  discoverBridge().reload?.();
}
