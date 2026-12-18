/**
 * The row's re-sync button.
 *
 * Re-reads the scene from its source and repaints the dialog. The busy state
 * is this button's alone: the controller's refresh is the open path without
 * the frame work, and a second click while it runs would only repeat it.
 */
import { t } from "@/lib/i18n";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faRotate,
  Icon,
} from "@/native/stash";
import { React } from "@/ui/react";
import { sceneActionHandlers } from "./handlers";
import { ScrapeLinkDialog } from "./scrape-link-dialog";

export function RefreshAction(): unknown {
  const [refreshing, setRefreshing] = React.useState(false);
  const [scraping, setScraping] = React.useState(false);

  const refresh = (): void => {
    if (refreshing) return;
    setRefreshing(true);
    Promise.resolve(sceneActionHandlers()?.refresh()).finally(() =>
      setRefreshing(false)
    );
  };

  return (
    <>
      <span className="sdl-refresh-split">
        <Button
          variant="secondary"
          className="sdl-refresh-btn"
          disabled={refreshing}
          aria-label={t("sdl.dialog.action.refresh")}
          onClick={refresh}
        >
          <span className="sdl-action-icon">
            <Icon
              icon={faRotate}
              className={refreshing ? "fa-spin" : undefined}
            />
          </span>
          <span className="sdl-dp-btxt" data-sdl-lbl="">
            {t("sdl.dialog.action.refresh")}
          </span>
        </Button>
        <Dropdown drop="up" className="sdl-refresh-more" autoClose>
          <DropdownToggle
            variant="secondary"
            className="sdl-refresh-caret"
            aria-label={t("sdl.dialog.action.more")}
            title={t("sdl.dialog.action.more")}
          >
            ▾
          </DropdownToggle>
          <DropdownMenu>
            <DropdownItem onClick={() => setScraping(true)}>
              {t("sdl.dialog.action.scrapeLink")}
            </DropdownItem>
          </DropdownMenu>
        </Dropdown>
      </span>
      {scraping ? (
        <ScrapeLinkDialog
          onClose={() => setScraping(false)}
          onSubmit={(link) => sceneActionHandlers()?.scrapeShots(link)}
        />
      ) : null}
    </>
  );
}
