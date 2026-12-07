// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The row's indexer search button, and the rule for when it exists.
 *
 * The button is only useful while Jackett is configured and the last attempt
 * did not prove it unreachable. The availability hook is called by the row on
 * every render — including owned scenes, where the button itself is not drawn —
 * so turning the provider back on clears the remembered failure.
 */
import { providerStateOf } from "@/config/provider-state";
import { t } from "@/lib/i18n";
import { Button, faMagnifyingGlass, Icon } from "@/native/stash";
import { React } from "@/ui/react";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { setIndexerDown, useDialogSearch } from "../search/state";
import { sceneActionHandlers } from "./handlers";

export function useIndexerAvailability(): boolean {
  // An empty settings map is "not loaded yet" and stays optimistic, so a
  // configured setup does not flash the button out.
  const settings = usePluginSettings();
  const jackettOn = Object.keys(settings).length
    ? providerStateOf(settings).indexer
    : true;
  const indexerDown = useDialogSearch((state) => state.indexerDown);
  // Turning the provider back on is the way out; merely opening another
  // scene is not — the failure is remembered until something changes.
  const wasOn = React.useRef(jackettOn);
  React.useEffect(() => {
    if (jackettOn && !wasOn.current) setIndexerDown(false);
    wasOn.current = jackettOn;
  }, [jackettOn]);
  return jackettOn && !indexerDown;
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
          ? t("sdl.dialog.search.query.searching")
          : t("sdl.dialog.search.query.resources")}
      </span>
    </Button>
  );
}
