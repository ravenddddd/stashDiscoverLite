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
  Icon,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import Sortable from "sortablejs";
import {
  moveOverviewEntry,
  OVERVIEW_GROUP,
  OVERVIEW_LABEL,
  OVERVIEW_TYPES,
  overviewTypeEnabled,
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
        heading={t("sdl.settings.browsing.overview.layout")}
        sub={t("sdl.settings.browsing.overview.layoutHint")}
      >
        <Button
          variant="secondary"
          className="sdl-overview-open"
          onClick={() => setOpen(true)}
        >
          {t("sdl.settings.general.edit")}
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
          ? "native.scene"
          : "native.performer"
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
    (type) =>
      overviewTypeEnabled(type) && !entries.some((entry) => entry.type === type)
  );

  return (
    <Modal
      show
      onHide={props.onClose}
      keyboard
      className="sdl-overview-modal"
      size="lg"
    >
      <ModalHeader closeButton closeLabel={t("sdl.general.close")}>
        <ModalTitle>{t("sdl.settings.browsing.overview.layout")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("sdl.settings.browsing.overview.intro")}</p>
        {entries.length ? (
          <div className="sdl-drag-list" ref={hostRef}>
            {entries.map((entry) => {
              // A module over a switched-off list stays in the layout (so it
              // returns when the list does) but is not drawn: say so, and do
              // not let it be removed by accident.
              const off = !overviewTypeEnabled(entry.type);
              return (
                <div
                  className="sdl-drag-row sdl-overview-row"
                  key={entry.type}
                  data-type={entry.type}
                >
                  <span
                    className="sdl-drag-grip sdl-overview-grip"
                    aria-hidden="true"
                  >
                    <Icon icon={faGripVertical} />
                  </span>
                  <span className="sdl-drag-who">
                    {/* The two kinds, drawn with the nav's own pair: the scenes
                      tab's play mark and the performers tab's person. */}
                    <KindMark type={entry.type} />
                    <span className="sdl-drag-name">
                      {t(OVERVIEW_LABEL[entry.type])}
                    </span>
                    {off ? (
                      <span className="text-muted sdl-overview-off">
                        {t("sdl.settings.browsing.overview.off")}
                      </span>
                    ) : null}
                  </span>
                  <Button
                    variant="secondary"
                    className="sdl-overview-remove"
                    disabled={off}
                    aria-label={t("sdl.settings.browsing.overview.remove", {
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
              );
            })}
          </div>
        ) : (
          <p className="text-muted">
            {t("sdl.settings.browsing.overview.empty")}
          </p>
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
              {t("sdl.settings.browsing.overview.add")}
            </DropdownToggle>
            <DropdownMenu>
              {unused.map((type) => (
                <DropdownItem
                  key={type}
                  eventKey={type}
                  onSelect={() => {
                    commit([...latest.current, { type }]);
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
            {t("sdl.settings.general.done")}
          </Button>
        </span>
      </ModalFooter>
    </Modal>
  );
}
