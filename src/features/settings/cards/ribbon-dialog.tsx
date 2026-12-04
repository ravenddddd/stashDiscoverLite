// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The card ribbon's settings row and the dialog it opens.
 *
 * A cover has one ribbon slot; the popover row already lists every status
 * mark. The dialog orders the kinds and switches each on or off, and every
 * change writes the whole list at once (a JSON value under `cardRibbon`, see
 * `config/card-ribbon`), the way the overview layout does.
 *
 * The list is SortableJS on the grip only, the same shape the source order and
 * the overview layout use: the row's switch must stay clickable, so the rest
 * of the row does not drag.
 */
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import {
  Button,
  FormSwitch,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import Sortable from "sortablejs";
import {
  moveRibbonEntry,
  parseCardRibbon,
  RIBBON_LABEL,
  type RibbonEntry,
} from "@/config/card-ribbon";
import { Setting } from "../fields/setting-section";

/** The settings row: a heading, a sentence, and the button into the dialog. */
export function CardRibbonSetting(props: {
  /** The stored `cardRibbon` value, as the settings map holds it. */
  raw: unknown;
  onSave(entries: RibbonEntry[]): void;
}): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Setting
        heading={t("dp.settings.cardRibbon")}
        sub={t("dp.settings.cardRibbonHint")}
      >
        <Button
          variant="secondary"
          className="sdl-card-ribbon-open"
          onClick={() => setOpen(true)}
        >
          {t("dp.settings.cardRibbonEdit")}
        </Button>
      </Setting>
      {open ? (
        <CardRibbonDialog
          initial={parseCardRibbon(props.raw)}
          onSave={props.onSave}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function CardRibbonDialog(props: {
  initial: RibbonEntry[];
  onSave(entries: RibbonEntry[]): void;
  onClose(): void;
}): unknown {
  const [entries, setEntries] = React.useState<RibbonEntry[]>(props.initial);
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  // The drag handler runs outside React's render, so it reads these.
  const latest = React.useRef(entries);
  latest.current = entries;
  const saveRef = React.useRef(props.onSave);
  saveRef.current = props.onSave;

  const commit = (next: RibbonEntry[]): void => {
    setEntries(next);
    saveRef.current(next);
  };

  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const sorter = Sortable.create(host, {
      handle: ".sdl-ribbon-grip",
      animation: 150,
      ghostClass: "sdl-source-ghost",
      chosenClass: "sdl-source-chosen",
      onEnd(event) {
        const from = event.oldIndex;
        const to = event.newIndex;
        if (from === undefined || to === undefined || from === to) return;
        const next = moveRibbonEntry(latest.current, from, to);
        latest.current = next;
        setEntries(next);
        saveRef.current(next);
      },
    });
    return () => sorter.destroy();
  }, []);

  return (
    <Modal
      show
      onHide={props.onClose}
      keyboard
      className="sdl-ribbon-modal"
      size="lg"
    >
      <ModalHeader closeButton closeLabel={t("modal.close")}>
        <ModalTitle>{t("dp.settings.cardRibbon")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("dp.settings.cardRibbonIntro")}</p>
        <div className="sdl-ribbon-list" ref={hostRef}>
          {entries.map((entry) => (
            <div
              className="sdl-ribbon-row"
              key={entry.kind}
              data-kind={entry.kind}
            >
              <span
                className="sdl-source-grip sdl-ribbon-grip"
                title={t("dp.settings.cardRibbonDrag")}
                aria-hidden="true"
              >
                ⠿
              </span>
              <span className="sdl-ribbon-who">
                {/* The colour the kind wears on the card, so the row says
                    which tone the reader is ordering. */}
                <span
                  className={`sdl-ribbon-swatch sdl-card-ribbon-${entry.kind}`}
                  aria-hidden="true"
                />
                <span className="sdl-ribbon-name">
                  {t(RIBBON_LABEL[entry.kind])}
                </span>
              </span>
              <FormSwitch
                id={`sdl-ribbon-${entry.kind}`}
                checked={entry.enabled}
                onChange={() =>
                  commit(
                    latest.current.map((candidate) =>
                      candidate.kind === entry.kind
                        ? { ...candidate, enabled: !candidate.enabled }
                        : candidate
                    )
                  )
                }
              />
            </div>
          ))}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="primary" onClick={props.onClose}>
          {t("dp.settings.overviewDone")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
