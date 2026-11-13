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
// biome-ignore lint/correctness/noUnusedImports: JSX uses it (classic transform)
import { React } from "@/ui/react";
import {
  selectionAll,
  selectionBarModel,
  selectionExit,
  selectionIgnore,
  useSelection,
} from "../selection";
import { useTabView } from "../state/tab-view";

export function SelectionBar(): unknown {
  useSelection((state) => state);
  useTabView((view) => view.revision);

  const model = selectionBarModel();
  const canAct = model.count > 0 && !model.busy;

  return (
    <div className="sdl-tabsel">
      {/* Exit / count / select-all form one control; only inside a
          `.btn-group` do the borders collapse into a single outer frame. */}
      <ButtonGroup role="group">
        <Button
          variant="secondary"
          className="sdl-tabsel-x"
          title={t("tab.select.exit")}
          aria-label={t("tab.select.exit")}
          onClick={selectionExit}
        >
          <Icon icon={faTimes} />
        </Button>
        <span
          className="btn btn-secondary sdl-tabsel-count"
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
          className={`sdl-tabsel-all${model.allOn ? " on" : ""}`}
          title={
            model.allOn
              ? t("tab.select.page.deselect")
              : t("tab.select.page.select")
          }
          aria-label={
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
        className="sdl-tabsel-ignore"
        disabled={!canAct}
        onClick={selectionIgnore}
      >
        {t("tab.select.ignore")}
      </Button>
    </div>
  );
}
