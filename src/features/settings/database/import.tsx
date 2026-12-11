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
import {
  type BackupFile,
  type BackupList,
  listBackups,
  restoreBackup,
} from "@/api/backup";
import { pluginErrorMessage } from "@/api/plugin-op";
import { formatDate, t } from "@/lib/i18n";
import { serverText } from "@/lib/plugin-error";
import { Alert, Button, FormSwitch } from "@/native/stash";
import { React } from "@/ui/react";
import { PickFileDialog, type PickFileRow } from "@/ui/pick-file-dialog";
import { toast } from "@/ui/toast";
import { Setting } from "../fields/setting-section";
import { sizeText } from "../fields/stat-tile";

const REASON_KEYS: Record<string, string> = {
  "not-sqlite": "sdl.settings.database.import.reason.notSqlite",
  unreadable: "sdl.settings.database.import.reason.unreadable",
  "too-new": "sdl.settings.database.import.reason.tooNew",
  "not-our-db": "sdl.settings.database.import.reason.notOurDatabase",
};

function reasonText(file: BackupFile, supported: number): string {
  const key =
    REASON_KEYS[file.reason] ??
    "sdl.settings.database.import.reason.unreadable";
  if (file.reason === "too-new") {
    return t(key, {
      version: String(file.schema ?? "?"),
      supported: String(supported),
    });
  }
  return t(key);
}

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

  React.useEffect(() => {
    let live = true;
    listBackups()
      .then((value) => {
        if (live) setListing(value);
      })
      .catch((failure: unknown) => {
        if (live) setLoadError(pluginErrorMessage(failure));
      });
    return () => {
      live = false;
    };
  }, []);

  const files = listing?.files ?? [];
  const selected = files.find(
    (file) => file.name === chosen && file.importable
  );
  const rows: PickFileRow[] = files.map((file) => ({
    key: file.name,
    label: `${formatDate(file.at, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })} · ${t(
      file.kind === "preimport"
        ? "sdl.settings.database.import.kind.preimport"
        : "sdl.settings.database.import.kind.export"
    )}`,
    meta: file.importable
      ? `${sizeText(file.bytes)} · ${t("sdl.settings.database.import.schema", {
          version: String(file.schema ?? "?"),
        })}`
      : `${sizeText(file.bytes)} · ${reasonText(
          file,
          listing?.host_schema ?? 0
        )}`,
    disabled: !file.importable,
  }));

  const run = (): void => {
    if (!selected) return;
    setBusy(true);
    setError("");
    restoreBackup(selected.name, backupFirst)
      .then((result) => {
        toast(t("sdl.settings.database.import.done", { file: result.file }));
        window.location.reload();
      })
      .catch((failure: unknown) => {
        const text = pluginErrorMessage(failure);
        setError(text);
        toast(text, { variant: "danger" });
        setBusy(false);
      });
  };

  let hint: unknown = t("sdl.settings.database.import.loading");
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
      {listing?.active_downloads ? (
        <p className="text-warning">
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
      title={t("sdl.settings.database.import.title")}
      hint={hint}
      rows={rows}
      chosen={chosen}
      onChoose={setChosen}
      onClose={props.onClose}
      onConfirm={run}
      confirmLabel={t("sdl.settings.database.import.confirm")}
      busy={busy}
      confirmDisabled={!selected}
    >
      {warnings}
    </PickFileDialog>
  );
}
