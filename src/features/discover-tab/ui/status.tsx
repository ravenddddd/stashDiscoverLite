/**
 * The list's own facts, drawn at the right of the toolbar row.
 *
 * What the list can answer and when its head was last read: the two facts a
 * reader otherwise has to guess from a page that stops early. The sentence is
 * shared with the Discover scene-feed views (`ui/scene-list/list-note`); the tab only supplies
 * the numbers from its published view model.
 *
 * A fresh read behind the quick first paint says "refreshing" in place of the
 * age; when it fails, the rows stay and a retry sits beside the sentence.
 *
 * The result index and the pager this file used to draw now live in
 * `ui/scene-list`, where all three lists get them from the same place.
 */
import { t } from "@/lib/i18n";
import { Button, faRotate, Icon } from "@/native/stash";
import { listNoteText } from "@/ui/scene-list/list-note";
import { useTabStore } from "../state/session";
import { refreshTab } from "../controller";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

export function TabStatus(): unknown {
  const state = useTabStore();
  const failed = !!state.refreshFailed;
  const phase = state.refreshing
    ? ("refreshing" as const)
    : failed
      ? ("failed" as const)
      : undefined;
  return (
    <>
      {listNoteText({
        cached: state.filteredCount,
        confirmedAt: state.tabFetchedAt,
        phase,
      })}
      {failed && !state.refreshing ? (
        <Button
          size="sm"
          variant="secondary"
          className="sdl-note-retry"
          title={t("sdl.state.retry")}
          aria-label={t("sdl.state.retry")}
          onClick={() => void refreshTab()}
        >
          <Icon icon={faRotate} />
        </Button>
      ) : null}
    </>
  );
}
