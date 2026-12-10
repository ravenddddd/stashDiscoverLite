/**
 * The newest and trending lists' manual refresh.
 *
 * One action, so the menu holds one item: re-read the list now, with the
 * stream's stored pages and refresh clock reset. While that read runs the
 * toggle is disabled — a second click would start the same head walk again.
 */
import { t } from "@/lib/i18n";
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faRotate,
  Icon,
} from "@/native/stash";
import { Tip } from "@/ui/tip";
import { React } from "@/ui/react";
import { pageActions } from "@/features/core/context";
import { toast } from "@/ui/toast";

export function StreamRefresh(props: {
  view: string;
  /** A stored-rows list has no source read to force: the item says so. */
  cacheOnly: boolean;
}): unknown {
  const [busy, setBusy] = React.useState(false);
  const run = () => {
    const action = pageActions().refreshStream;
    if (!action) return;
    setBusy(true);
    toast(t("sdl.scenes.refresh.started"));
    void Promise.resolve(action(props.view))
      .then((ok) => {
        // A failed read keeps its rows and says why in the status line; only
        // an answer that landed is worth the second toast.
        if (ok !== false) toast(t("sdl.scenes.refresh.done"));
      })
      .finally(() => setBusy(false));
  };
  return (
    <Dropdown className="sdl-tab-scan">
      <Tip
        label={
          props.cacheOnly
            ? t("sdl.scenes.refresh.cacheOnly")
            : t("sdl.scenes.refresh.title")
        }
      >
        <DropdownToggle
          variant="secondary"
          id="sdl-stream-refresh-toggle"
          aria-label={t("sdl.scenes.refresh.title")}
          disabled={busy || props.cacheOnly}
        >
          <Icon icon={faRotate} />
        </DropdownToggle>
      </Tip>
      <DropdownMenu>
        <DropdownItem onClick={run}>
          {t("sdl.scenes.refresh.item")}
        </DropdownItem>
      </DropdownMenu>
    </Dropdown>
  );
}
