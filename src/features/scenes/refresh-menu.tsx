/**
 * The subscription feed's refresh menu.
 *
 * The entity tab's scan menu, one feed over: a dropdown behind a rotate icon
 * with the two passes a subscription list has — this source now, or every
 * source. It is drawn only on the subscription feed, and only once the feed
 * knows its source; there is nothing to refresh otherwise.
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
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { pageActions } from "@/features/core/context";
import { boxNameForEndpoint } from "@/lib/box-name";
import { refreshSubscriptions } from "./sync-source";

export function RefreshMenu(props: {
  endpoint: string;
  /** The pass finished: the feed re-reads its clock for the status note. */
  onSynced?: () => void;
}): unknown {
  const run = (endpoint: string | null) => {
    void refreshSubscriptions(endpoint).then((ran) => {
      // New rows land at the head: the list restarts at page 1, the way the
      // entity tab's "scan for new releases" does.
      if (!ran) return;
      pageActions().restartDataset?.("subscribed");
      props.onSynced?.();
    });
  };
  return (
    <Dropdown className="sdl-tab-scan">
      <Tip label={t("sdl.scenes.sync.title")}>
        <DropdownToggle
          variant="secondary"
          id="sdl-feed-sync-toggle"
          aria-label={t("sdl.scenes.sync.title")}
        >
          <Icon icon={faRotate} />
        </DropdownToggle>
      </Tip>
      <DropdownMenu>
        <DropdownItem onClick={() => run(props.endpoint)}>
          {t("sdl.scenes.sync.current", {
            source: boxNameForEndpoint(props.endpoint),
          })}
        </DropdownItem>
        <DropdownItem onClick={() => run(null)}>
          {t("sdl.scenes.sync.all")}
        </DropdownItem>
      </DropdownMenu>
    </Dropdown>
  );
}
