// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The database card's "back up the database" row and its dialog.
 *
 * The file is the plugin's own SQLite, so putting it back is copying it over
 * `data/sdl.sqlite3`. It is written under `assets/` — the one directory Stash
 * serves — with a random token in its name, and deleted as soon as the
 * browser has started reading it; the media worker sweeps whatever a closed
 * tab left behind. Settings and the custom fields are not in it: they live in
 * Stash's `config.yml` and Stash's own database, which Stash's backup covers.
 */
import { pluginErrorMessage, runPluginOp } from "@/api/plugin-op";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import {
  Button,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import { Setting } from "./fields/setting-section";
import { sizeText } from "./fields/stat-tile";

interface Snapshot {
  token: string;
  file: string;
  url: string;
  bytes: number;
}

export function BackupDbSetting(): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Setting heading={t("dp.db.backup")} sub={t("dp.db.backupHint")}>
        <Button
          variant="secondary"
          className="sdl-backup-open"
          onClick={() => setOpen(true)}
        >
          {t("dp.db.backupOpen")}
        </Button>
      </Setting>
      {open ? <BackupDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function BackupDialog(props: { onClose(): void }): unknown {
  const [snapshot, setSnapshot] = React.useState<Snapshot | null>(null);
  const [error, setError] = React.useState("");
  const [done, setDone] = React.useState(false);
  // The file is deleted once the browser has started reading it; this keeps a
  // second delete (on close) from firing at a file that is already gone.
  const cleaned = React.useRef(false);

  const clean = (token: string): void => {
    if (cleaned.current) return;
    cleaned.current = true;
    void runPluginOp({
      mode: "store",
      op: "backup.cleanup",
      payload: { token },
    }).catch(() => undefined);
  };

  React.useEffect(() => {
    let live = true;
    runPluginOp<Snapshot>({
      mode: "store",
      op: "backup.create",
      payload: {},
    })
      .then((value) => {
        if (!live) return;
        if (!value?.url) {
          setError(t("dp.db.backupFailed", { message: "no answer" }));
          return;
        }
        setSnapshot(value);
      })
      .catch((cause: unknown) => {
        if (live) {
          setError(
            t("dp.db.backupFailed", { message: pluginErrorMessage(cause) })
          );
        }
      });
    return () => {
      live = false;
    };
  }, []);

  const download = (): void => {
    if (!snapshot) return;
    // A plain anchor keeps the browser's own download handling: the file is
    // fetched from Stash and saved where downloads go.
    const anchor = document.createElement("a");
    anchor.href = snapshot.url;
    anchor.download = snapshot.file;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    clean(snapshot.token);
    setDone(true);
  };

  return (
    <Modal
      show
      onHide={() => {
        if (snapshot) clean(snapshot.token);
        props.onClose();
      }}
      keyboard
      className="sdl-backup-modal"
    >
      <ModalHeader closeButton closeLabel={t("modal.close")}>
        <ModalTitle>{t("dp.db.backup")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("dp.db.backupIntro")}</p>
        {error ? <p className="text-danger">{error}</p> : null}
        {snapshot ? (
          <p className="sdl-backup-file">
            {t("dp.db.backupFile", {
              file: snapshot.file,
              size: sizeText(snapshot.bytes),
            })}
          </p>
        ) : null}
        {done ? (
          <p className="sdl-backup-done">{t("dp.db.backupDone")}</p>
        ) : null}
      </ModalBody>
      <ModalFooter>
        <Button
          variant="secondary"
          onClick={() => {
            if (snapshot) clean(snapshot.token);
            props.onClose();
          }}
        >
          {t("dp.db.backupClose")}
        </Button>
        <Button
          variant="primary"
          disabled={!snapshot || done}
          onClick={download}
        >
          {t("dp.db.backupDownload")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
