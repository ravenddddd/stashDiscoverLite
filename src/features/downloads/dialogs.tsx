/**
 * The three dialogs the downloads page opens: stop/remove, catch-up steps and
 * the manual file picker. Each acts through the plugin's own ops; the page
 * reloads once a dialog reports done.
 */
import {
  clearDownload,
  actOnDownload,
  pickFile,
  refreshRow,
  type DownloadFile,
  type DownloadRow,
} from "@/api/downloads";
import { pluginErrorMessage } from "@/api/plugin-op";
import { whisparrAct } from "@/api/whisparr";
import { downloaderSpec } from "@/config/downloaders";
import { t, tn } from "@/lib/i18n";
import {
  Button,
  FormCheck,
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
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";
import { providerName, rowTitle } from "./format";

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
  const whisperr = row.provider === "whisparr";
  const spec = downloaderSpec(row.provider);
  const configured = Boolean(
    spec && String(settings?.[spec.urlKey] ?? "").trim()
  );
  const hasKey = !!(row.torrent_hash || row.torrent_id);
  const canRemove = whisperr
    ? !!String(row.external_id || "")
    : hasKey && configured && spec !== undefined;
  const canFiles = canRemove && remove && row.status !== "imported";
  const reason = canRemove
    ? ""
    : whisperr
      ? t("sdl.downloads.action.remove.hint.noMovie")
      : !configured
        ? t("sdl.downloads.action.remove.hint.unconfigured")
        : !hasKey
          ? t("sdl.downloads.action.remove.hint.noTorrent", {
              provider: providerName(row.provider),
            })
          : "";
  // The files option hangs off the client removal; its own note explains why
  // it cannot be used, and the row above already names the blocker otherwise.
  const filesNote = !canRemove
    ? ""
    : !remove
      ? t("sdl.downloads.action.remove.hint.requiresDownloader", {
          action: t("sdl.downloads.action.remove.downloader", {
            provider: providerName(row.provider),
          }),
        })
      : row.status === "imported"
        ? t("sdl.downloads.action.remove.hint.importedFiles")
        : "";

  const removeLabel = (
    <>
      {t("sdl.downloads.action.remove.downloader", {
        provider: providerName(row.provider),
      })}
      {whisperr ? (
        <> {t("sdl.downloads.action.remove.hint.whisparrQueue")}</>
      ) : null}
    </>
  );

  const confirm = (): void => {
    setBusy(true);
    const removing = canRemove && remove;
    const action = removing
      ? whisperr
        ? whisparrAct(row.scene_key, "remove", { files }).then((result) => {
            if (result.queue_failed) {
              toast(t("sdl.downloads.action.remove.queueFailed"), {
                variant: "danger",
              });
            }
          })
        : actOnDownload(row.scene_key, "remove", files)
      : clearDownload(row.scene_key);
    action
      .then(() => {
        // The row disappears either way; only the client-side removal needs
        // a word, because that change is outside this page.
        if (removing)
          toast(
            t("sdl.downloads.action.remove.done", {
              provider: providerName(row.provider),
            })
          );
        props.onDone();
      })
      .catch((error: unknown) =>
        toast(
          t("sdl.general.failed", {
            subject: t("sdl.downloads.action.remove"),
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
      <ModalHeader closeButton closeLabel={tn("actions.close")}>
        <ModalTitle>{t("sdl.downloads.action.remove")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>
          {t("sdl.downloads.action.remove.body", {
            title: rowTitle(row),
          })}
        </p>
        <FormCheck
          id={`${id}-record`}
          type="checkbox"
          checked
          disabled
          label={t("sdl.downloads.action.remove.record")}
        />
        <FormCheck
          id={`${id}-remove`}
          type="checkbox"
          checked={remove}
          disabled={!canRemove}
          onChange={() => setRemove(!remove)}
          label={
            canRemove ? (
              removeLabel
            ) : (
              <Tip label={reason}>
                <span>{removeLabel}</span>
              </Tip>
            )
          }
        />
        <FormCheck
          id={`${id}-files`}
          type="checkbox"
          checked={files}
          disabled={!canFiles}
          onChange={() => setFiles(!files)}
          label={
            filesNote ? (
              <Tip label={filesNote}>
                <span>
                  {t("sdl.downloads.action.remove.files", {
                    provider: providerName(row.provider),
                  })}
                </span>
              </Tip>
            ) : (
              t("sdl.downloads.action.remove.files", {
                provider: providerName(row.provider),
              })
            )
          }
        />
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {tn("actions.cancel")}
        </Button>
        <Button variant="danger" disabled={busy} onClick={confirm}>
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("sdl.downloads.action.remove")
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

export function StepsDialog(props: {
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
        toast(t("sdl.downloads.action.steps.done"));
        props.onDone();
      })
      .catch((error: unknown) =>
        toast(pluginErrorMessage(error), { variant: "danger" })
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal show onHide={props.onClose} centered keyboard>
      <ModalHeader closeButton closeLabel={tn("actions.close")}>
        <ModalTitle>{t("sdl.downloads.action.steps")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("sdl.downloads.action.steps.body", { title: rowTitle(row) })}</p>
        <FormCheck
          id={`${id}-metadata`}
          type="checkbox"
          checked={metadataDone ? true : metadata}
          disabled={metadataDone}
          onChange={() => setMetadata(!metadata)}
          label={
            metadataDone
              ? t("sdl.downloads.action.steps.metadata.done")
              : t("sdl.downloads.action.steps.metadata")
          }
        />
        <FormCheck
          id={`${id}-generate`}
          type="checkbox"
          checked={generateDone ? true : generate}
          disabled={generateDone}
          onChange={() => setGenerate(!generate)}
          label={
            generateDone
              ? t("sdl.downloads.action.steps.generate.done")
              : t("sdl.downloads.action.steps.generate")
          }
        />
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {tn("actions.cancel")}
        </Button>
        <Button variant="primary" disabled={busy || nothing} onClick={run}>
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            tn("actions.apply")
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
        props.onDone();
      })
      .catch((error: unknown) =>
        toast(pluginErrorMessage(error), { variant: "danger" })
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal show onHide={props.onClose} centered size="lg" keyboard>
      <ModalHeader closeButton closeLabel={tn("actions.close")}>
        <ModalTitle>{t("sdl.downloads.action.import.title")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("sdl.downloads.action.import.hint")}</p>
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
          {tn("actions.cancel")}
        </Button>
        <Button variant="primary" disabled={busy} onClick={run}>
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            tn("actions.apply")
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
