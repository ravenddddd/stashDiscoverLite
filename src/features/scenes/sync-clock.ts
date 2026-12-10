/**
 * When the last `Sync` pass ran, shared by the surfaces that show it.
 *
 * The subscription feed's status note and the refresh menu both want the
 * time, and a `Sync` the page load dispatched (`syncIfDue`) must reach the
 * note too. One small external store answers all three, so a surface does not
 * fetch a plugin process of its own every time it repaints.
 */
import { syncStatus } from "@/api/tasks";

let at = 0;
const listeners = new Set<() => void>();

export function syncClockSnapshot(): number {
  return at;
}

export function subscribeSyncClock(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function setSyncClock(value: number): void {
  if (value === at) return;
  at = value;
  for (const listener of listeners) listener();
}

/** Ask the store for the last pass's time; a failure keeps what is shown. */
export function refreshSyncClock(): void {
  void syncStatus()
    .then((status) => setSyncClock(Number(status?.at ?? 0)))
    .catch(() => undefined);
}
