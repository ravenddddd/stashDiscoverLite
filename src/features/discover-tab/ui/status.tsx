/**
 * The list's own facts, drawn at the right of the toolbar row.
 *
 * What the list can answer and when its head was last read: the two facts a
 * reader otherwise has to guess from a page that stops early. The sentence and
 * retry control are shared with the standalone entity pages.
 */
import { ListStatus } from "@/ui/scene-list/list-status";
import { useTabStore } from "../state/session";
import { refreshTab } from "../controller";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

export function TabStatus(): unknown {
  const state = useTabStore();
  const failed = !!state.refreshFailed;
  return (
    <ListStatus
      cached={state.filteredCount}
      confirmedAt={state.tabFetchedAt}
      refreshing={state.refreshing}
      failed={failed}
      onRetry={() => void refreshTab()}
    />
  );
}
