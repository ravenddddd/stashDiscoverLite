/**
 * The manual shot/trailer scrape dialog.
 *
 * A scene can be missing the source link a scraper rule matches, so this asks
 * for a link by hand and lets the backend match it against the enabled rules.
 */
import { t } from "@/lib/i18n";
import {
  Button,
  FormControl,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import { React } from "@/ui/react";

export function ScrapeLinkDialog(props: {
  onClose(): void;
  onSubmit(link: string): Promise<void> | void;
}): unknown {
  const [link, setLink] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const trimmed = link.trim();
  const valid = /^https?:\/\//i.test(trimmed);
  const submit = (): void => {
    if (!valid || busy) return;
    setBusy(true);
    void Promise.resolve()
      .then(() => props.onSubmit(trimmed))
      .catch(() => undefined)
      .finally(() => {
        setBusy(false);
        props.onClose();
      });
  };
  return (
    <Modal
      show
      onHide={props.onClose}
      centered
      className="sdl-scrape-link-dialog"
    >
      <ModalHeader closeButton closeLabel={t("native.actions.close")}>
        <ModalTitle>{t("sdl.dialog.scrape.title")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div className="sdl-dialog-field">
          <label htmlFor="sdl-scrape-link-input">
            {t("sdl.dialog.scrape.link")}
          </label>
          <FormControl
            id="sdl-scrape-link-input"
            className="input-control"
            value={link}
            autoFocus
            placeholder="https://"
            onChange={(event: { target: { value: string } }) =>
              setLink(event.target.value)
            }
            onKeyDown={(event: { key: string; preventDefault(): void }) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              submit();
            }}
          />
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" disabled={busy} onClick={props.onClose}>
          {t("native.actions.cancel")}
        </Button>
        <Button variant="primary" disabled={!valid || busy} onClick={submit}>
          {t("sdl.dialog.scrape.submit")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
