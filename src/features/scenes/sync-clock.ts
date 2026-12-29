/**
 * When the last `Sync` pass ran, shared by the surfaces that show it.
 *
 * The subscription feed's status note and the refresh menu both want the
 * time, and a `Sync` the page load dispatched (`syncIfDue`) must reach the
 * note too. One small store answers all three, so a surface does not fetch a
 * plugin process of its own every time it repaints.
 */
import { create } from "zustand";
import { syncStatus } from "@/api/tasks";

export const useSyncClock = create<{ at: number }>(() => ({ at: 0 }));

/** Ask the store for the last pass's time; a failure keeps what is shown. */
export function refreshSyncClock(): void {
  void syncStatus()
    .then((status) => {
      const value = Number(status?.at ?? 0);
      if (value === useSyncClock.getState().at) return;
      useSyncClock.setState({ at: value });
    })
    .catch(() => undefined);
}
