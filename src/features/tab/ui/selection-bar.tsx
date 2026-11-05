/**
 * The multi-select action group, React-owned.
 *
 * It joins Stash's native filter toolbar and uses the native `Button` and
 * `ButtonGroup`, so height, radius and hover match the surrounding controls.
 * The bar re-renders on two signals: the selection revision (a pick changed the
 * count) and the card store (paging changed the page count).
 */
import { t } from "@/lib/i18n";
import {
  Button,
  ButtonGroup,
  Icon,
  faCheck,
  faSquare,
  faTimes,
} from "@/native/stash";
import { React } from "@/ui/react";
import {
  getSelectionRevision,
  selectionAll,
  selectionBarModel,
  selectionExit,
  selectionIgnore,
  selectionImport,
  subscribeSelection,
} from "../selection";
import { getTabCards, subscribeTabCards } from "../state/tab-cards";

export function SelectionBar(): unknown {
  React.useSyncExternalStore(
    subscribeSelection,
    getSelectionRevision,
    getSelectionRevision
  );
  React.useSyncExternalStore(subscribeTabCards, getTabCards, getTabCards);

  const model = selectionBarModel();
  const canAct = model.count > 0 && !model.busy;

  return (
    <div className="sdr-tabsel">
      {/* Exit / count / select-all form one control; only inside a
          `.btn-group` do the borders collapse into a single outer frame. */}
      <ButtonGroup role="group">
        <Button
          variant="secondary"
          className="sdr-tabsel-x"
          title={t("tab.select.exit")}
          onClick={selectionExit}
        >
          <Icon icon={faTimes} />
        </Button>
        <span
          className="btn btn-secondary sdr-tabsel-count"
          aria-live="polite"
          title={t("tab.select.count", {
            count: model.count,
            pageCount: model.pageCount,
          })}
        >
          {model.busy ? model.progress : String(model.count)}
        </span>
        <Button
          variant="secondary"
          className={`sdr-tabsel-all${model.allOn ? " on" : ""}`}
          title={
            model.allOn
              ? t("tab.select.page.deselect")
              : t("tab.select.page.select")
          }
          onClick={selectionAll}
        >
          <Icon icon={model.allOn ? faCheck : faSquare} />
        </Button>
      </ButtonGroup>

      <Button
        variant="secondary"
        className="sdr-tabsel-ignore"
        disabled={!canAct}
        onClick={selectionIgnore}
      >
        {t("tab.select.ignore")}
      </Button>
      <Button
        variant="primary"
        className="sdr-tabsel-import"
        disabled={!canAct}
        onClick={selectionImport}
      >
        {t("tab.select.add")}
      </Button>
    </div>
  );
}
