/**
 * The database card's "import" row and its dialog.
 *
 * A snapshot is picked from Stash's backup directory — the same place the
 * export writes — never uploaded: the file has to be on the Stash host. The
 * import replaces the whole plugin database, so the dialog says what that
 * covers, offers to keep a copy of the current one first, and warns about
 * downloads the ledger will forget. Restored ledgers are the truth: cache
 * files they do not name are swept by the backend.
 */
import { type BackupList, listBackups, restoreBackup } from "@/api/backup";
import { pluginErrorMessage } from "@/api/plugin-op";
import { formatDate, t } from "@/lib/i18n";
import { serverText } from "@/lib/plugin-error";
import { LoadingIndicator } from "@/native/components/Shared/LoadingIndicator";
import { Alert, Button, FormSwitch } from "@/native/stash";
import { React } from "@/ui/react";
import { useMountedRef } from "@/ui/hooks/use-mounted-ref";
import {
  PickFileDialog,
  type PickFileRow,
} from "@/ui/controls/pick-file-dialog";
import { toast } from "@/ui/toast";
import { Setting } from "../fields/setting-section";
import { sizeText } from "../fields/stat-tile";

export function ImportDbSetting(): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Setting
        heading={t("sdl.settings.database.import")}
        sub={t("sdl.settings.database.import.hint")}
      >
        <Button
          variant="secondary"
          className="sdl-import-open"
          onClick={() => setOpen(true)}
        >
          {t("sdl.settings.database.import.open")}
        </Button>
      </Setting>
      {open ? <ImportDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ImportDialog(props: { onClose(): void }): unknown {
  const [listing, setListing] = React.useState<BackupList | null>(null);
  const [loadError, setLoadError] = React.useState("");
  const [chosen, setChosen] = React.useState("");
  const [backupFirst, setBackupFirst] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const id = React.useId();

  const mounted = useMountedRef();
  React.useEffect(() => {
    listBackups()
      .then((value) => {
        if (mounted.current) setListing(value);
      })
      .catch((failure: unknown) => {
        if (mounted.current) setLoadError(pluginErrorMessage(failure));
      });
  }, []);

  const files = listing?.files ?? [];
  const selected = files.find(
    (file) => file.name === chosen && file.importable
  );
  const rows: PickFileRow[] = files.map((file) => ({
    key: file.name,
    title: formatDate(file.at, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
    sub: file.name,
    meta: sizeText(file.bytes),
    note:
      file.schema === null
        ? t("sdl.settings.database.import.cannot")
        : t("sdl.settings.database.import.schema", {
            version: String(file.schema),
          }),
    disabled: !file.importable,
  }));

  const run = (): void => {
    if (!selected) return;
    setBusy(true);
    setError("");
    restoreBackup(selected.name, backupFirst)
      .then((result) => {
        toast(t("sdl.settings.database.import.done", { file: result.file }));
        // Let the toast paint before the reload tears the page down.
        window.setTimeout(() => window.location.reload(), 600);
      })
      .catch((failure: unknown) => {
        const text = pluginErrorMessage(failure);
        setError(text);
        toast(text, { variant: "danger" });
        setBusy(false);
      });
  };

  const loading = !listing && !loadError;
  let hint: unknown;
  if (loadError) {
    hint = loadError;
  } else if (listing) {
    hint = listing.ok
      ? t("sdl.settings.database.import.dir", { dir: listing.dir })
      : listing.code
        ? serverText({ code: listing.code })
        : listing.detail;
    if (listing.ok && !files.length) {
      hint = t("sdl.settings.database.import.empty", { dir: listing.dir });
    }
  }

  const warnings = (
    <>
      {loading ? <LoadingIndicator /> : null}
      {listing?.active_downloads ? (
        <p className="text-muted">
          {t("sdl.settings.database.import.active", {
            count: listing.active_downloads,
          })}
        </p>
      ) : null}
      <FormSwitch
        id={`${id}-backup-first`}
        checked={backupFirst}
        onChange={() => setBackupFirst(!backupFirst)}
        label={t("sdl.settings.database.import.backupFirst")}
      />
      {error ? <Alert variant="danger">{error}</Alert> : null}
    </>
  );

  return (
    <PickFileDialog
      title={t("sdl.settings.database.import")}
      hint={hint}
      rows={rows}
      chosen={chosen}
      onChoose={setChosen}
      onClose={props.onClose}
      onConfirm={run}
      busy={busy}
      confirmDisabled={!selected}
    >
      {warnings}
    </PickFileDialog>
  );
}
