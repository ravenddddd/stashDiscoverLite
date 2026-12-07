// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The row's re-sync button.
 *
 * Re-reads the scene from its source and repaints the dialog. The busy state
 * is this button's alone: the controller's refresh is the open path without
 * the frame work, and a second click while it runs would only repeat it.
 */
import { t } from "@/lib/i18n";
import { Button, faRotate, Icon } from "@/native/stash";
import { React } from "@/ui/react";
import { sceneActionHandlers } from "./handlers";

export function RefreshAction(): unknown {
  const [refreshing, setRefreshing] = React.useState(false);

  const refresh = (): void => {
    if (refreshing) return;
    setRefreshing(true);
    Promise.resolve(sceneActionHandlers()?.refresh()).finally(() =>
      setRefreshing(false)
    );
  };

  return (
    <Button
      variant="secondary"
      className="sdl-refresh-btn"
      disabled={refreshing}
      aria-label={t("sdl.dialog.action.refresh")}
      onClick={refresh}
    >
      <span
        className="sdl-refresh-icon sdl-action-icon"
        data-busy={refreshing ? "1" : undefined}
      >
        <Icon icon={faRotate} />
      </span>
      <span className="sdl-dp-btxt" data-sdl-lbl="">
        {t("sdl.dialog.action.refresh")}
      </span>
    </Button>
  );
}
