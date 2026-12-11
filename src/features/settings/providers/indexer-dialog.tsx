/**
 * The indexer's own settings: address and API key.
 *
 * The card row keeps the status, the settings button and the provider select.
 * The dialog never tests on its own; a manual connection test is what arms the
 * row's automatic check and what unlocks Save.
 */
import { indexerCheck } from "@/api/indexers";
import { indexerKeys, indexerSpec } from "@/config/indexers";
import { settingText } from "@/config/settings-registry";
import { t, tn } from "@/lib/i18n";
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
  autoFingerprint,
  indexerFingerprintParts,
} from "../sources/auto-check";
import type { ConnectionResult } from "../sources/connection-status";
import { useManualCheck } from "../sources/use-manual-check";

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
  // One identity for "the values this answer belongs to", shared by the
  // dialog's tested state and the row's armed fingerprint.
  const fingerprint = autoFingerprint(
    indexerFingerprintParts(draft.kind, draft.url, draft.key)
  );
  const { canSave, failure, badge, checking, run } = useManualCheck({
    id: draft.kind,
    fingerprint,
    known: props.known,
    name: spec.name,
    // `check` closes over the draft of the render that made the call.
    check: () =>
      indexerCheck({ type: draft.kind, url: draft.url, key: draft.key }),
  });

  return (
    <Modal show onHide={props.onClose} centered>
      <ModalHeader closeButton closeLabel={tn("actions.close")}>
        <ModalTitle>{spec.name}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div className="sdl-dialog-form">
          <div className="sdl-dialog-field">
            <label htmlFor="sdl-idx-url">
              {t("sdl.settings.providers.indexer.url")}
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
              {t("sdl.settings.providers.indexer.key")}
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
            onClick={() => void run(true)}
          >
            {checking ? (
              <Spinner animation="border" size="sm" />
            ) : (
              t("sdl.settings.general.connectionTest")
            )}
          </Button>
        </span>
        <Button variant="secondary" onClick={props.onClose}>
          {tn("actions.cancel")}
        </Button>
        <Button
          variant="primary"
          disabled={!canSave}
          title={
            canSave
              ? undefined
              : t("sdl.settings.providers.general.saveNeedsTest")
          }
          onClick={() => {
            props.onSave({
              [keys.url]: url.trim(),
              [keys.key]: apiKey.trim(),
            });
          }}
        >
          {t("sdl.settings.providers.general.save")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
