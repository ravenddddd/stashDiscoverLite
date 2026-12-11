/**
 * The row's indexer search button, and the rule for when it exists.
 *
 * The button is only useful while the indexer is configured and the last
 * attempt did not prove this provider-and-configuration pair unreachable.
 * The failure is remembered by identity in the search store, so turning the
 * provider back on (a new identity) clears it without a reset of its own.
 */
import {
  currentIndexerProvider,
  indexerIdentity,
} from "@/config/indexer-identity";
import { providerStateOf } from "@/config/provider-state";
import { t } from "@/lib/i18n";
import { Button, faMagnifyingGlass, Icon } from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";
import { indexerDownFor, useDialogSearch } from "../search/state";
import { sceneActionHandlers } from "./handlers";

export function useIndexerAvailability(): boolean {
  // An empty settings map is "not loaded yet" and stays optimistic, so a
  // configured setup does not flash the button out.
  const settings = usePluginSettings();
  const jackettOn = Object.keys(settings).length
    ? providerStateOf(settings).indexer
    : true;
  // The failure belongs to the provider and configuration it was learned
  // under; another identity (or turning the provider back on) starts clean.
  const switched = useDialogSearch((state) => state.provider);
  const health = useDialogSearch((state) => state.indexerHealth);
  const provider = currentIndexerProvider(settings, switched);
  return (
    jackettOn && !indexerDownFor(health, indexerIdentity(settings, provider))
  );
}

export function SearchAction(): unknown {
  const searching = useDialogSearch((state) => state.loading);
  return (
    <Button
      variant="primary"
      disabled={searching}
      onClick={() => sceneActionHandlers()?.search()}
    >
      <span className="sdl-dp-bico">
        <Icon icon={faMagnifyingGlass} />
      </span>
      <span className="sdl-dp-btxt" data-sdl-lbl="">
        {searching
          ? t("sdl.dialog.action.searching")
          : t("sdl.dialog.action.search")}
      </span>
    </Button>
  );
}
