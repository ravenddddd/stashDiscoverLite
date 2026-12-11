/**
 * A modal radio list of files to pick one from.
 *
 * The downloads page's manual import uses it for a row's candidate videos;
 * the database import uses the same control for the snapshots in Stash's
 * backup directory. The caller owns the selection and the confirm action.
 */
import { tn } from "@/lib/i18n";
import {
  Badge,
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
  /** The bold first line. */
  title: string;
  /** The small second line: a full path, or the file name. */
  sub?: string;
  /** A secondary badge after the title (a kind, a state). */
  badge?: string;
  /** The bold right-hand figure (a size). */
  meta?: string;
  /** The right-hand note under it (a duration, a schema version). */
  note?: string;
  /** The row cannot be chosen. */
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
    <Modal
      show
      onHide={() => {
        if (!props.busy) props.onClose();
      }}
      centered
      size="lg"
      keyboard
    >
      <ModalHeader closeButton closeLabel={tn("actions.close")}>
        <ModalTitle>{props.title}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        {props.hint ? <p className="text-muted">{props.hint}</p> : null}
        <div className="sdl-files">
          {props.rows.map((row, index) => (
            <FormCheck
              key={row.key}
              id={`${id}-${index}`}
              type="radio"
              name={`${id}-file`}
              className={row.disabled ? "is-disabled" : undefined}
              checked={row.key === props.chosen}
              disabled={row.disabled}
              onChange={() => {
                if (!row.disabled) props.onChoose(row.key);
              }}
              label={
                <>
                  <span className="sdl-file-name">
                    <span className="sdl-file-title">
                      <span className="sdl-file-title-text">{row.title}</span>
                      {row.badge ? (
                        <Badge variant="secondary">{row.badge}</Badge>
                      ) : null}
                    </span>
                    {row.sub ? (
                      <small className="text-muted">{row.sub}</small>
                    ) : null}
                  </span>
                  {row.meta || row.note ? (
                    <span className="sdl-file-meta">
                      {row.meta ? <b>{row.meta}</b> : null}
                      {row.note ? (
                        <span className="text-muted">{row.note}</span>
                      ) : null}
                    </span>
                  ) : null}
                </>
              }
            />
          ))}
        </div>
        {props.children}
      </ModalBody>
      <ModalFooter>
        <Button
          variant="secondary"
          disabled={props.busy}
          onClick={props.onClose}
        >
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
