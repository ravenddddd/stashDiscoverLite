// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The download policies: a settings row that opens the editor.
 *
 * A policy is the qB category and flags, the downloader-path → library-path
 * mapping, and the Stash group and tags an import adds — all resolved before
 * a push and written onto the ledger row, so editing a policy never changes a
 * download already in flight. The built-in "default" is not stored here: it
 * mirrors the old per-provider mapping row above, and is what a source with
 * no policy falls back to. The editor itself is `download-policies-dialog`.
 */
import { t } from "@/lib/i18n";
import { Button } from "@/native/stash";
import { React } from "@/ui/react";
import {
  profileRecord,
  providerOf,
  storedDownloadProfiles,
  type DownloadProfile,
} from "@/config/download-profiles";
import { Setting } from "../fields/setting-section";
import { useSettingsForm } from "../sections/form";
import { DownloadPoliciesDialog } from "./download-policies-dialog";

export function DownloadPoliciesSetting(): unknown {
  const { settings, loaded, save } = useSettingsForm();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Setting
        heading={t("sdl.settings.providers.downloader.policies")}
        sub={t("sdl.settings.providers.downloader.policies.hint")}
      >
        <Button
          variant="secondary"
          disabled={!loaded}
          onClick={() => setOpen(true)}
        >
          {t("sdl.settings.providers.downloader.policies.action.edit")}
        </Button>
      </Setting>
      {open ? (
        <DownloadPoliciesDialog
          settings={settings}
          onClose={() => setOpen(false)}
          onSaveProfiles={(list) => {
            // The dialog edits one downloader's policies; the other side's
            // records are carried through untouched.
            const provider = providerOf(settings);
            const others = storedDownloadProfiles(settings).filter(
              (profile) => profile.provider !== provider
            );
            save(
              "downloadProfiles",
              JSON.stringify([...others, ...list].map(profileRecord))
            );
          }}
        />
      ) : null}
    </>
  );
}
