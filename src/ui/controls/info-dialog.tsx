/**
 * A plain information dialog: a title, a few paragraphs and a close button.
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

export function InfoDialog(props: {
  title: string;
  paragraphs: string[];
  onClose(): void;
}): unknown {
  return (
    <Modal
      show
      onHide={props.onClose}
      keyboard
      centered
      className="sdl-info-dialog"
    >
      <ModalHeader closeButton closeLabel={t("native.actions.close")}>
        <ModalTitle>{props.title}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        {props.paragraphs.map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </ModalBody>
      <ModalFooter>
        <Button variant="primary" onClick={props.onClose}>
          {t("native.actions.close")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
