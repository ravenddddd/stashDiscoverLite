/**
 * The list's facts and retry control, at the right of a toolbar row.
 *
 * The injected tab, the standalone entity pages and the Discover feeds read the
 * same note and draw the same retry button; only the host fields differ.
 */
import { t } from "@/lib/i18n";
import { Button, faRotate, Icon } from "@/native/stash";
import { listNoteText } from "./list-note";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

export function ListStatus(props: {
  cached: number;
  confirmedAt?: number;
  refreshing?: boolean;
  failed?: boolean;
  onRetry?: () => void;
}): unknown {
  const phase = props.refreshing
    ? ("refreshing" as const)
    : props.failed
      ? ("failed" as const)
      : undefined;
  return (
    <>
      {listNoteText({
        cached: props.cached,
        confirmedAt: props.confirmedAt,
        phase,
      })}
      {props.failed && !props.refreshing && props.onRetry ? (
        <Button
          size="sm"
          variant="secondary"
          className="sdl-note-retry"
          title={t("sdl.state.retry")}
          aria-label={t("sdl.state.retry")}
          onClick={props.onRetry}
        >
          <Icon icon={faRotate} />
        </Button>
      ) : null}
    </>
  );
}
