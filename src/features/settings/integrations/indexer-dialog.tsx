// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The indexer's own settings: address and API key.
 *
 * The card row keeps the status, the settings button and the provider select.
 * The dialog never tests on its own; a manual connection test is what arms the
 * row's automatic check and what unlocks Save.
 */
import { pluginErrorMessage, serverText } from "@/api/plugin-op";
import { indexerCheck, type IndexerCheck } from "@/api/indexers";
import { indexerKeys, indexerSpec } from "@/config/indexers";
import { settingText } from "@/config/settings-registry";
import { t } from "@/lib/i18n";
import {
  Badge,
  Button,
  FormControl,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import {
  autoCheckKey,
  autoFingerprint,
  indexerFingerprintParts,
  setAutoArmed,
} from "../sources/auto-check";
import type { ConnectionResult } from "../sources/connection-status";
import { toastCheckFailure } from "../sources/check-toast";

export function IndexerDialog(props: {
  settings: Record<string, unknown> | null;
  kind: string;
  /** The row's latest answer: the dialog opens on the state the row shows. */
  known?: ConnectionResult;
  onClose(): void;
  onSave(patch: Record<string, unknown>): void;
}): unknown {
  const spec = indexerSpec(props.kind) ?? indexerSpec("jackett")!;
  const keys = indexerKeys(props.kind);
  const [url, setUrl] = React.useState(() =>
    settingText(props.settings, keys.url)
  );
  const [apiKey, setApiKey] = React.useState(() =>
    settingText(props.settings, keys.key)
  );
  const draft = { kind: props.kind, url: url.trim(), key: apiKey.trim() };
  const draftKey = JSON.stringify(draft);
  const [check, setCheck] = React.useState<IndexerCheck | null>(
    props.known ?? null
  );
  const [checking, setChecking] = React.useState(false);
  const [checkedKey, setCheckedKey] = React.useState(
    props.known ? draftKey : ""
  );
  const inputRef = React.useRef(draft);
  inputRef.current = draft;
  const keyRef = React.useRef(draftKey);
  keyRef.current = draftKey;

  const arm = (ok: boolean): void => {
    const current = inputRef.current;
    const fingerprint = autoFingerprint(
      indexerFingerprintParts(current.kind, current.url, current.key)
    );
    void setAutoArmed(autoCheckKey(current.kind), ok, fingerprint).catch(
      () => undefined
    );
  };

  const run = (): Promise<void> => {
    const current = inputRef.current;
    setChecking(true);
    return indexerCheck({
      type: current.kind,
      url: current.url,
      key: current.key,
    })
      .then((result) => {
        setCheck(result);
        setCheckedKey(keyRef.current);
        arm(result.state === "ok");
        if (result.state !== "ok") {
          toastCheckFailure(spec.name, result.detail, result.hint);
        }
      })
      .catch((error: unknown) => {
        const detail = pluginErrorMessage(error);
        setCheck({ state: "fail", detail });
        setCheckedKey(keyRef.current);
        arm(false);
        toastCheckFailure(spec.name, detail);
      })
      .finally(() => setChecking(false));
  };

  const tested = !!check && checkedKey === draftKey && !checking;
  const canSave = tested && check?.state === "ok";
  const failure =
    tested && check?.state !== "ok"
      ? [serverText(check?.detail), serverText(check?.hint)]
          .filter(Boolean)
          .join(" · ")
      : "";
  const badge = checking
    ? {
        variant: "info",
        text: t("sdl.settings.integrations.general.check.checking"),
      }
    : !check
      ? {
          variant: "secondary",
          text: t("sdl.settings.integrations.general.statusUntested"),
        }
      : !tested
        ? {
            variant: "warning",
            text: t("sdl.settings.integrations.general.statusUntested"),
          }
        : check.state === "ok"
          ? {
              variant: "success",
              text: t("sdl.settings.integrations.general.check.ok"),
            }
          : {
              variant: "danger",
              text: t("sdl.settings.integrations.general.check.fail"),
            };

  return (
    <Modal show onHide={props.onClose} centered>
      <ModalHeader closeButton closeLabel={t("dp.download.close")}>
        <ModalTitle>{spec.name}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div className="sdl-dialog-form">
          <div className="sdl-dialog-field">
            <label htmlFor="sdl-idx-url">
              {t("sdl.settings.integrations.indexer.url")}
            </label>
            <FormControl
              id="sdl-idx-url"
              className="input-control"
              value={url}
              onChange={(event: Event) =>
                setUrl((event.target as HTMLInputElement).value)
              }
            />
          </div>
          <div className="sdl-dialog-field">
            <label htmlFor="sdl-idx-key">
              {t("sdl.settings.integrations.indexer.key")}
            </label>
            <FormControl
              id="sdl-idx-key"
              className="input-control"
              type="password"
              value={apiKey}
              onChange={(event: Event) =>
                setApiKey((event.target as HTMLInputElement).value)
              }
            />
          </div>
        </div>
      </ModalBody>
      <ModalFooter>
        <span className="d-flex align-items-center mr-auto">
          <Tip label={failure}>
            <Badge variant={badge.variant} className="mr-2">
              {badge.text}
            </Badge>
          </Tip>
          <Button
            variant="secondary"
            disabled={checking}
            onClick={() => void run()}
          >
            {checking ? (
              <Spinner animation="border" size="sm" />
            ) : (
              t("sdl.settings.integrations.general.check.now")
            )}
          </Button>
        </span>
        <Button variant="secondary" onClick={props.onClose}>
          {t("dp.download.cancel")}
        </Button>
        <Button
          variant="primary"
          disabled={!canSave}
          title={
            canSave
              ? undefined
              : t("sdl.settings.integrations.general.saveNeedsTest")
          }
          onClick={() => {
            props.onSave({
              [keys.url]: url.trim(),
              [keys.key]: apiKey.trim(),
            });
          }}
        >
          {t("dp.download.save")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
