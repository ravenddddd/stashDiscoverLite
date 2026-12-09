// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The import's Identify-options row: a button that opens the viewer.
 *
 * The dialog is read-only and mirrors Stash's own Taggers options; see
 * `identify-options-dialog` for what it shows and why.
 */
import { t } from "@/lib/i18n";
import { Button } from "@/native/stash";
import { React } from "@/ui/react";
import { IdentifyOptionsDialog } from "./identify-options-dialog";

/** The settings row's control: a button that opens the viewer. */
export function ImportIdentifySetting(): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t("sdl.settings.general.view")}
      </Button>
      {open ? <IdentifyOptionsDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}
