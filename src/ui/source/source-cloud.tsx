/**
 * The cloud the plugin puts before a name that only exists on the source.
 *
 * Same marker as the card titles: dimmed, with the "not in library" tooltip.
 * The plugin's own component, not a copy from Stash.
 */
import { t } from "@/lib/i18n";
import { faCloud, Icon } from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "../react";

export function SourceCloud(): unknown {
  return (
    <span
      className="sdl-title-mark"
      title={t("sdl.general.notInLibrary")}
      aria-label={t("sdl.general.notInLibrary")}
    >
      <Icon className="mx-0" icon={faCloud} />
    </span>
  );
}
