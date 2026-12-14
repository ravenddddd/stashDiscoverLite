/**
 * The confirmation before a path probe writes a marker into a Stash folder.
 *
 * Both the downloader path mapping and Whisparr's root mapping use the same
 * marker probe; the dialog explains what it writes and offers to connect
 * without the test when Stash cannot write there.
 */
import { t } from "@/lib/i18n";
import {
  Button,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

export function PathTestDialog(props: {
  note: string;
  className?: string;
  onClose(): void;
  onSkip(): void;
  /** Absent when the provider cannot list its side, leaving only the skip. */
  onTest?: () => void;
}): unknown {
  const classes = ["sdl-path-test", props.className].filter(Boolean).join(" ");
  return (
    <Modal show onHide={props.onClose} centered className={classes}>
      <ModalHeader
        closeButton
        closeLabel={t("native.actions.close")}
        onHide={props.onClose}
      >
        <ModalTitle>{t("sdl.settings.providers.path.testTitle")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{props.note}</p>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {t("native.actions.cancel")}
        </Button>
        <Button variant="secondary" onClick={props.onSkip}>
          {t("sdl.settings.providers.path.testSkip")}
        </Button>
        {props.onTest ? (
          <Button variant="primary" onClick={props.onTest}>
            {t("sdl.settings.general.connectionTest")}
          </Button>
        ) : null}
      </ModalFooter>
    </Modal>
  );
}
