/**
 * A modal radio list of files to pick one from.
 *
 * The downloads page's manual import uses it for a row's candidate videos;
 * the database import uses the same control for the snapshots in Stash's
 * backup directory. The caller owns the selection and the confirm action.
 */
import { tn } from "@/lib/i18n";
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

export interface PickFileRow {
  /** Stable identity, also the radio's value. */
  key: string;
  label: string;
  /** A second fact (size, duration, reason), joined with a dot. */
  meta?: string;
  /** The row cannot be chosen; `meta` should say why. */
  disabled?: boolean;
}

export function PickFileDialog(props: {
  title: unknown;
  /** A sentence above the list, or null/undefined for none. */
  hint?: unknown;
  /** Extra content under the list, such as a switch or a warning. */
  children?: unknown;
  rows: readonly PickFileRow[];
  chosen: string;
  onChoose(key: string): void;
  onClose(): void;
  onConfirm(): void;
  confirmLabel?: unknown;
  busy?: boolean;
  confirmDisabled?: boolean;
}): unknown {
  const id = React.useId();
  return (
    <Modal show onHide={props.onClose} centered size="lg" keyboard>
      <ModalHeader closeButton closeLabel={tn("actions.close")}>
        <ModalTitle>{props.title}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        {props.hint ? <p>{props.hint}</p> : null}
        {props.rows.map((row, index) => (
          <FormCheck
            key={row.key}
            id={`${id}-${index}`}
            type="radio"
            name={`${id}-file`}
            checked={props.chosen === row.key}
            disabled={row.disabled}
            onChange={() => {
              if (!row.disabled) props.onChoose(row.key);
            }}
            label={row.meta ? `${row.label} · ${row.meta}` : row.label}
          />
        ))}
        {props.children}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {tn("actions.cancel")}
        </Button>
        <Button
          variant="primary"
          disabled={props.busy || props.confirmDisabled}
          onClick={props.onConfirm}
        >
          {props.busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            (props.confirmLabel ?? tn("actions.apply"))
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
