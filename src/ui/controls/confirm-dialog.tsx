/**
 * The second step of a destructive settings action, in Stash's own shape.
 *
 * Stash's task rows open a dialog that names the action and asks for the
 * confirmation in its footer (see "Clean generated files"); its choices live
 * in the body. These actions do the same instead of arming on the first
 * click: the trigger is a danger button, and this dialog is where the action
 * actually runs.
 */
import { t } from "@/lib/i18n";
import {
  Button,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
} from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

export function ConfirmDialog(props: {
  /** The action's own name, as Stash titles its task dialogs. */
  title: string;
  /** The sentence, and any field the action needs. */
  children?: unknown;
  /** Shown while the action runs. */
  busy?: boolean;
  /** Keeps the confirm button off until the body's own condition is met. */
  disabled?: boolean;
  onConfirm(): void;
  onClose(): void;
}): unknown {
  return (
    <Modal
      show
      onHide={props.onClose}
      keyboard
      centered
      className="sdl-confirm-modal"
    >
      <ModalHeader closeButton closeLabel={t("native.actions.close")}>
        <ModalTitle>{props.title}</ModalTitle>
      </ModalHeader>
      <ModalBody>{props.children}</ModalBody>
      <ModalFooter>
        <Button
          variant="secondary"
          disabled={props.busy}
          onClick={props.onClose}
        >
          {t("native.actions.cancel")}
        </Button>
        <Button
          variant="danger"
          disabled={props.busy || props.disabled}
          onClick={props.onConfirm}
        >
          {props.busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("native.actions.confirm")
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
