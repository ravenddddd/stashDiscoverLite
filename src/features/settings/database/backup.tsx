// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The database card's "back up the database" row and its dialog.
 *
 * Opening the dialog touches nothing: it asks where Stash's backup directory
 * is and offers three actions — write a copy there, download one, or close.
 * The copy is the plugin's own SQLite, so putting it back is copying it over
 * `data/sdl.sqlite3`.
 *
 * A downloaded copy is written under `assets/` (the one directory Stash
 * serves) with a random token in its name, and deleted as soon as the browser
 * has started reading it; the media worker sweeps whatever a closed tab left
 * behind. A copy written to the backup directory is the reader's to keep.
 *
 * Settings and the custom fields are not in the file: settings live in
 * Stash's `config.yml` and the fields in Stash's own database, which Stash's
 * backup covers.
 */
import { pluginErrorMessage, runPluginOp } from "@/api/plugin-op";
import { discoverBridge } from "@/stores/discover-bridge";
import { t, tn } from "@/lib/i18n";
import { React } from "@/ui/react";
import {
  Button,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import { Setting } from "../fields/setting-section";
import { sizeText } from "../fields/stat-tile";

interface Snapshot {
  token: string;
  file: string;
  url: string;
  bytes: number;
}

interface Target {
  ok: boolean;
  dir: string;
  detail: string;
}

export function BackupDbSetting(): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Setting
        heading={t("sdl.settings.database.backup")}
        sub={t("sdl.settings.database.backup.hint")}
      >
        <Button
          variant="secondary"
          className="sdl-backup-open"
          onClick={() => setOpen(true)}
        >
          {t("sdl.settings.database.backup.open")}
        </Button>
      </Setting>
      {open ? <BackupDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function BackupDialog(props: { onClose(): void }): unknown {
  const [target, setTarget] = React.useState<Target | null>(null);
  const [exported, setExported] = React.useState("");
  const [downloaded, setDownloaded] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  // The temporary file is deleted once the browser has started reading it;
  // this keeps a second delete (on close) from firing at a file already gone.
  const cleaned = React.useRef(false);

  // Stash's toast has one non-default look: danger. A success is the plain
  // one, and the dialog's own line says what happened besides.
  const toast = (text: string, variant?: "danger"): void => {
    discoverBridge().toast?.(text, variant ? { variant } : undefined);
  };

  React.useEffect(() => {
    let live = true;
    runPluginOp<Target>({ mode: "store", op: "backup.target", payload: {} })
      .then((value) => {
        if (live) setTarget(value ?? { ok: false, dir: "", detail: "" });
      })
      .catch(() => {
        if (live) setTarget({ ok: false, dir: "", detail: "" });
      });
    return () => {
      live = false;
    };
  }, []);

  const clean = (token: string): void => {
    if (cleaned.current) return;
    cleaned.current = true;
    void runPluginOp({
      mode: "store",
      op: "backup.cleanup",
      payload: { token },
    }).catch(() => undefined);
  };

  const exportToDirectory = (): void => {
    setBusy(true);
    setError("");
    runPluginOp<{ file: string; path: string; bytes: number }>({
      mode: "store",
      op: "backup.export",
      payload: {},
    })
      .then((value) => {
        if (!value?.file) throw new Error("no file");
        const written = t("sdl.settings.database.backup.exported", {
          file: value.file,
          size: sizeText(value.bytes),
        });
        setExported(written);
        toast(written);
      })
      .catch((cause: unknown) => {
        const message = pluginErrorMessage(cause);
        setError(
          t("sdl.general.failed", {
            subject: t("sdl.settings.database.backup.subject"),
            message,
          })
        );
        toast(
          t("sdl.general.failed", {
            subject: t("sdl.settings.database.backup.subject"),
            message,
          }),
          "danger"
        );
      })
      .finally(() => setBusy(false));
  };

  const download = (): void => {
    setBusy(true);
    setError("");
    runPluginOp<Snapshot>({ mode: "store", op: "backup.create", payload: {} })
      .then((value) => {
        if (!value?.url) throw new Error("no snapshot");
        // A plain anchor keeps the browser's own download handling: the file
        // is fetched from Stash and saved where downloads go.
        const anchor = document.createElement("a");
        anchor.href = value.url;
        anchor.download = value.file;
        anchor.rel = "noopener";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        clean(value.token);
        setDownloaded(true);
      })
      .catch((cause: unknown) => {
        const message = pluginErrorMessage(cause);
        setError(
          t("sdl.general.failed", {
            subject: t("sdl.settings.database.backup.subject"),
            message,
          })
        );
        toast(
          t("sdl.general.failed", {
            subject: t("sdl.settings.database.backup.subject"),
            message,
          }),
          "danger"
        );
      })
      .finally(() => setBusy(false));
  };

  return (
    <Modal
      show
      onHide={() => props.onClose()}
      keyboard
      className="sdl-backup-modal"
    >
      <ModalHeader closeButton closeLabel={t("sdl.general.close")}>
        <ModalTitle>{t("sdl.settings.database.backup")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("sdl.settings.database.backup.hint")}</p>
        {target === null ? null : target.ok ? (
          <p className="sdl-backup-target">
            {t("sdl.settings.database.backup.target", { dir: target.dir })}
          </p>
        ) : (
          <p className="text-danger">
            {t("sdl.settings.database.backup.targetUnknown")} {target.detail}
          </p>
        )}
        {exported ? <p className="sdl-backup-exported">{exported}</p> : null}
        {error ? <p className="text-danger">{error}</p> : null}
      </ModalBody>
      <ModalFooter>
        <Button
          variant="primary"
          className="sdl-backup-export"
          disabled={busy || !target?.ok}
          onClick={exportToDirectory}
        >
          {t("sdl.settings.database.backup.export")}
        </Button>
        <Button
          variant="secondary"
          className="sdl-backup-download"
          disabled={busy || downloaded}
          onClick={download}
        >
          {t("sdl.settings.database.backup.download")}
        </Button>
        <Button variant="secondary" onClick={() => props.onClose()}>
          {tn("actions.close")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
