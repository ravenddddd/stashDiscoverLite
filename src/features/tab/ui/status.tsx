/**
 * The list's own facts, drawn at the right of the toolbar row.
 *
 * What the list can answer and when its head was last read: the two facts a
 * reader otherwise has to guess from a page that stops early. The sentence is
 * shared with the Discover scene-feed views (`ui/list-note`); the tab only supplies
 * the numbers from its published view model.
 *
 * The result index and the pager this file used to draw now live in
 * `ui/scene-list`, where all three lists get them from the same place.
 */
import { listNoteText } from "@/ui/list-note";
import { useTabView } from "../state/tab-view";
// biome-ignore lint/correctness/noUnusedImports: JSX uses it (classic transform)
import { React } from "@/ui/react";

export function TabStatus(): unknown {
  const state = useTabView((view) => view.footer);
  if (!state.visible) return null;
  return listNoteText({
    cached: state.cached,
    confirmedAt: state.confirmedAt,
  });
}
