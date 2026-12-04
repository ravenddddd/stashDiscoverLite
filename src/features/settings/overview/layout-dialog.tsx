// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The overview layout's settings row and the dialog it opens.
 *
 * The row is one line at the end of the plugin card; the dialog is the editor.
 * Every change writes the whole layout at once (a JSON string in the plugin
 * settings, see `config/overview-layout`), so closing the dialog with "Done"
 * needs no save: the overview a reader switches back to already has it.
 *
 * The list is SortableJS on the grip only, the same shape the source order
 * uses: the rows hold a number field and a delete button, and either one would
 * be hard to hit if the whole row dragged.
 */
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faGripVertical,
  faPlayCircle,
  faTrashCan,
  faUser,
  FormControl,
  Icon,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import Sortable from "sortablejs";
import {
  clampRows,
  MAX_ROWS,
  MIN_ROWS,
  moveOverviewEntry,
  OVERVIEW_GROUP,
  OVERVIEW_LABEL,
  OVERVIEW_TYPES,
  parseOverviewLayout,
  type OverviewEntry,
  type OverviewType,
} from "@/config/overview-layout";
import { Setting } from "../fields/setting-section";

/** The settings row: a heading, a sentence, and the button into the dialog. */
export function OverviewLayoutSetting(props: {
  /** The stored `overviewLayout` value, as the settings map holds it. */
  raw: unknown;
  onSave(entries: OverviewEntry[]): void;
}): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Setting
        heading={t("dp.settings.overviewLayout")}
        sub={t("dp.settings.overviewLayoutHint")}
      >
        <Button
          variant="secondary"
          className="sdl-overview-open"
          onClick={() => setOpen(true)}
        >
          {t("dp.settings.overviewEdit")}
        </Button>
      </Setting>
      {open ? (
        <OverviewLayoutDialog
          initial={parseOverviewLayout(props.raw)}
          onSave={props.onSave}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** The row's number field: typed freely, committed on blur, clamped there. */
function RowsInput(props: {
  value: number;
  onChange(rows: number): void;
}): unknown {
  const [text, setText] = React.useState(String(props.value));
  React.useEffect(() => {
    setText(String(props.value));
  }, [props.value]);
  return (
    <FormControl
      type="number"
      className="input-control sdl-overview-rows"
      min={MIN_ROWS}
      max={MAX_ROWS}
      aria-label={t("dp.settings.overviewRows")}
      value={text}
      onChange={(event: Event) => {
        setText((event.target as HTMLInputElement).value);
      }}
      onBlur={() => {
        const next = clampRows(text);
        setText(String(next));
        props.onChange(next);
      }}
    />
  );
}

/**
 * The kind's mark: the scenes tab's play circle or the performers tab's person,
 * the same pair the dialog's rows and its add menu wear.
 */
function KindMark(props: { type: OverviewType }): unknown {
  return (
    <span
      className="sdl-overview-kind"
      aria-label={t(
        OVERVIEW_GROUP[props.type] === "scene"
          ? "dp.settings.overviewScene"
          : "dp.settings.overviewPerformer"
      )}
    >
      <Icon
        icon={OVERVIEW_GROUP[props.type] === "scene" ? faPlayCircle : faUser}
      />
    </span>
  );
}

function OverviewLayoutDialog(props: {
  initial: OverviewEntry[];
  onSave(entries: OverviewEntry[]): void;
  onClose(): void;
}): unknown {
  const [entries, setEntries] = React.useState<OverviewEntry[]>(props.initial);
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  // The drag handler runs outside React's render, so it reads these.
  const latest = React.useRef(entries);
  latest.current = entries;
  const saveRef = React.useRef(props.onSave);
  saveRef.current = props.onSave;

  const commit = (next: OverviewEntry[]): void => {
    setEntries(next);
    props.onSave(next);
  };

  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const sorter = Sortable.create(host, {
      handle: ".sdl-overview-grip",
      animation: 150,
      ghostClass: "sdl-source-ghost",
      chosenClass: "sdl-source-chosen",
      onEnd(event) {
        const from = event.oldIndex;
        const to = event.newIndex;
        if (from === undefined || to === undefined || from === to) return;
        const next = moveOverviewEntry(latest.current, from, to);
        latest.current = next;
        setEntries(next);
        saveRef.current(next);
      },
    });
    return () => sorter.destroy();
  }, []);

  const unused = OVERVIEW_TYPES.filter(
    (type) => !entries.some((entry) => entry.type === type)
  );

  return (
    <Modal
      show
      onHide={props.onClose}
      keyboard
      className="sdl-overview-modal"
      size="lg"
    >
      <ModalHeader closeButton closeLabel={t("modal.close")}>
        <ModalTitle>{t("dp.settings.overviewLayout")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("dp.settings.overviewIntro")}</p>
        {entries.length ? (
          <div className="sdl-drag-list sdl-overview-list" ref={hostRef}>
            {entries.map((entry) => (
              <div
                className="sdl-drag-row sdl-overview-row"
                key={entry.type}
                data-type={entry.type}
              >
                <span
                  className="sdl-drag-grip sdl-overview-grip"
                  title={t("dp.settings.overviewDrag")}
                  aria-hidden="true"
                >
                  <Icon icon={faGripVertical} />
                </span>
                <span className="sdl-drag-who sdl-overview-who">
                  {/* The two kinds, drawn with the nav's own pair: the scenes
                      tab's play mark and the performers tab's person. */}
                  <KindMark type={entry.type} />
                  <span className="sdl-drag-name sdl-overview-name">
                    {t(OVERVIEW_LABEL[entry.type])}
                  </span>
                </span>
                <RowsInput
                  value={entry.rows}
                  onChange={(rows) => {
                    if (rows === entry.rows) return;
                    commit(
                      latest.current.map((candidate) =>
                        candidate.type === entry.type
                          ? { ...candidate, rows }
                          : candidate
                      )
                    );
                  }}
                />
                <Button
                  variant="secondary"
                  className="sdl-overview-remove"
                  aria-label={t("dp.settings.overviewRemove", {
                    name: t(OVERVIEW_LABEL[entry.type]),
                  })}
                  onClick={() => {
                    commit(
                      latest.current.filter(
                        (candidate) => candidate.type !== entry.type
                      )
                    );
                  }}
                >
                  <Icon icon={faTrashCan} />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-muted">{t("dp.settings.overviewEmpty")}</p>
        )}
      </ModalBody>
      <ModalFooter>
        <span className="sdl-overview-add">
          {/* A menu behind one button, the way the source picker offers its
              sources: the types left to add are a list, not a form control. */}
          <Dropdown>
            <DropdownToggle
              variant="secondary"
              id="sdl-overview-add-toggle"
              disabled={!unused.length}
            >
              {t("dp.settings.overviewAdd")}
            </DropdownToggle>
            <DropdownMenu>
              {unused.map((type) => (
                <DropdownItem
                  key={type}
                  eventKey={type}
                  onSelect={() => {
                    commit([...latest.current, { type, rows: MIN_ROWS }]);
                  }}
                >
                  <span className="sdl-overview-add-item">
                    <KindMark type={type} />
                    {t(OVERVIEW_LABEL[type])}
                  </span>
                </DropdownItem>
              ))}
            </DropdownMenu>
          </Dropdown>
        </span>
        <span className="sdl-overview-actions">
          <Button variant="primary" onClick={props.onClose}>
            {t("dp.settings.overviewDone")}
          </Button>
        </span>
      </ModalFooter>
    </Modal>
  );
}
