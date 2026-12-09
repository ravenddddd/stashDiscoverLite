// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The cloud the plugin puts before a name that only exists on the source.
 *
 * Same marker as the card titles: dimmed, with the "not in library" tooltip.
 * The plugin's own component, not a copy from Stash.
 */
import { t } from "@/lib/i18n";
import { faCloud, Icon } from "@/native/stash";
import { React } from "./react";

export function SourceCloud(): unknown {
  return (
    <span
      className="sdl-title-cloud"
      title={t("sdl.general.notInLibrary")}
      aria-label={t("sdl.general.notInLibrary")}
    >
      <Icon icon={faCloud} />
    </span>
  );
}
