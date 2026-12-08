/**
 * The three dialogs the downloads page opens: stop/remove, catch-up steps and
 * the manual file picker. Each acts through the plugin's own ops; the page
 * reloads once a dialog reports done.
 */
import {
  clearDownload,
  downloadAction,
  pickFile,
  refreshRow,
  type DownloadFile,
  type DownloadRow,
} from "@/api/downloads";
import { pluginErrorMessage } from "@/api/plugin-op";
import { downloaderSpec } from "@/config/downloaders";
import { t, tn } from "@/lib/i18n";
import {
  Button,
  faCircleInfo,
  FormCheck,
  Icon,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { toast } from "@/ui/toast";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { providerName, rowTitle } from "./format";

/** A short explanation kept behind a tooltip, not printed into the dialog. */
function HintIcon(props: { label: string }): unknown {
  return (
    <Tip label={props.label}>
      <span className="sdl-dl-info" tabIndex={0} aria-label={props.label}>
        <Icon icon={faCircleInfo} />
      </span>
    </Tip>
  );
}

function OptionLabel(props: { text: string; hint?: string }): unknown {
  if (!props.hint) return <>{props.text}</>;
  return (
    <span className="sdl-dl-option">
      {props.text}
      <HintIcon label={props.hint} />
    </span>
  );
}

/**
 * A word Stash's own catalog carries, or the English fallback when the host
 * does not expose react-intl (`tn` answers with the id in that case).
 */
function nativeWord(id: string, fallback: string): string {
  const text = tn(id);
  return text && text !== id ? text : fallback;
}

export function DeleteDialog(props: {
  row: DownloadRow;
  onClose(): void;
  onDone(): void;
}): unknown {
  const row = props.row;
  const settings = usePluginSettings();
  const [remove, setRemove] = React.useState(false);
  const [files, setFiles] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const id = React.useId();
  const spec = downloaderSpec(row.provider);
  const configured = Boolean(
    spec && String(settings?.[spec.urlKey] ?? "").trim()
  );
  const hasKey = !!(row.torrent_hash || row.torrent_id);
  const canRemove = hasKey && configured && spec !== undefined;
  const canFiles = canRemove && remove && row.status !== "imported";
  const reason = !configured
    ? t("sdl.downloads.removeUnconfigured")
    : !hasKey
      ? row.provider === "whisparr"
        ? t("sdl.downloads.removeNoKeyWhisparr")
        : t("sdl.downloads.removeNoKey")
      : "";

  const confirm = (): void => {
    setBusy(true);
    const action =
      canRemove && remove
        ? downloadAction(row.scene_key, "remove", files)
        : clearDownload(row.scene_key);
    action
      .then(() => {
        toast(
          t(
            canRemove && remove
              ? "sdl.downloads.removedToast"
              : "sdl.downloads.stoppedToast"
          )
        );
        props.onDone();
      })
      .catch((error: unknown) =>
        toast(
          t("sdl.downloads.removeFailed", {
            message: pluginErrorMessage(error),
          }),
          {
            variant: "danger",
          }
        )
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal show onHide={props.onClose} centered keyboard>
      <ModalHeader
        closeButton
        closeLabel={nativeWord("actions.close", "Close")}
      >
        <ModalTitle>{t("sdl.downloads.removeTitle")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>
          {t("sdl.downloads.removeBody", {
            provider: providerName(row.provider),
            title: rowTitle(row),
          })}{" "}
          <HintIcon label={t("sdl.downloads.removeLocalNote")} />
        </p>
        <FormCheck
          id={`${id}-remove`}
          type="checkbox"
          checked={remove}
          disabled={!canRemove}
          onChange={() => setRemove(!remove)}
          label={
            <OptionLabel
              text={t("sdl.downloads.removeFrom", {
                provider: providerName(row.provider),
              })}
              hint={canRemove ? undefined : reason}
            />
          }
        />
        <FormCheck
          id={`${id}-files`}
          type="checkbox"
          checked={files}
          disabled={!canFiles}
          onChange={() => setFiles(!files)}
          label={
            <OptionLabel
              text={t("sdl.downloads.removeFiles")}
              hint={
                canFiles
                  ? undefined
                  : canRemove && !remove
                    ? t("sdl.downloads.removeFileFirst")
                    : row.status === "imported"
                      ? t("sdl.downloads.removeImportedFiles")
                      : reason
              }
            />
          }
        />
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {nativeWord("actions.cancel", "Cancel")}
        </Button>
        <Button variant="danger" disabled={busy} onClick={confirm}>
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("sdl.downloads.remove")
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

export function MoreDialog(props: {
  row: DownloadRow;
  onClose(): void;
  onDone(): void;
}): unknown {
  const row = props.row;
  const [metadata, setMetadata] = React.useState(row.metadata_at === 0);
  const [generate, setGenerate] = React.useState(row.generate_at === 0);
  const [busy, setBusy] = React.useState(false);
  const id = React.useId();
  const metadataDone = row.metadata_at !== 0;
  const generateDone = row.generate_at !== 0;
  const nothing = (!metadata || metadataDone) && (!generate || generateDone);

  const run = (): void => {
    setBusy(true);
    refreshRow(row.scene_key, { metadata, generate })
      .then(() => {
        toast(t("sdl.downloads.moreDone"));
        props.onDone();
      })
      .catch((error: unknown) =>
        toast(pluginErrorMessage(error), { variant: "danger" })
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal show onHide={props.onClose} centered keyboard>
      <ModalHeader
        closeButton
        closeLabel={nativeWord("actions.close", "Close")}
      >
        <ModalTitle>{t("sdl.downloads.moreTitle")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{rowTitle(row)}</p>
        <FormCheck
          id={`${id}-metadata`}
          type="checkbox"
          checked={metadataDone ? true : metadata}
          disabled={metadataDone}
          onChange={() => setMetadata(!metadata)}
          label={
            <OptionLabel
              text={t("sdl.downloads.moreMetadata")}
              hint={
                metadataDone
                  ? t("sdl.downloads.moreDoneMetadata")
                  : t("sdl.downloads.moreMetadataHint")
              }
            />
          }
        />
        <FormCheck
          id={`${id}-generate`}
          type="checkbox"
          checked={generateDone ? true : generate}
          disabled={generateDone}
          onChange={() => setGenerate(!generate)}
          label={
            <OptionLabel
              text={t("sdl.downloads.moreGenerate")}
              hint={
                generateDone
                  ? t("sdl.downloads.moreDoneGenerate")
                  : t("sdl.downloads.moreGenerateHint")
              }
            />
          }
        />
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {nativeWord("actions.cancel", "Cancel")}
        </Button>
        <Button variant="primary" disabled={busy || nothing} onClick={run}>
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("sdl.downloads.moreRun")
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

export function FilesDialog(props: {
  row: DownloadRow;
  files: DownloadFile[];
  onClose(): void;
  onDone(): void;
}): unknown {
  const [chosen, setChosen] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const id = React.useId();

  const run = (): void => {
    const file = props.files[chosen];
    if (!file) return;
    setBusy(true);
    pickFile(props.row.scene_key, file.path)
      .then(() => {
        toast(t("sdl.downloads.pickStarted"));
        props.onDone();
      })
      .catch((error: unknown) =>
        toast(pluginErrorMessage(error), { variant: "danger" })
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal show onHide={props.onClose} centered size="lg" keyboard>
      <ModalHeader
        closeButton
        closeLabel={nativeWord("actions.close", "Close")}
      >
        <ModalTitle>{t("sdl.downloads.pickTitle")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("sdl.downloads.pickHint")}</p>
        {props.files.map((file, index) => (
          <FormCheck
            key={file.path}
            id={`${id}-${index}`}
            type="radio"
            name={`${id}-file`}
            checked={chosen === index}
            onChange={() => setChosen(index)}
            label={
              file.duration
                ? `${file.path} · ${Math.round(file.size / (1024 * 1024))} MB · ${Math.floor(file.duration / 60)} min`
                : `${file.path} · ${Math.round(file.size / (1024 * 1024))} MB`
            }
          />
        ))}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {nativeWord("actions.cancel", "Cancel")}
        </Button>
        <Button variant="primary" disabled={busy} onClick={run}>
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("sdl.downloads.pickConfirm")
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
