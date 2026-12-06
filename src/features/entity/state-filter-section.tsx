/**
 * The state field's sidebar section, on Stash's performer, studio and tag
 * lists.
 *
 * Drawn the way Stash draws its own valued filters — (Any), (None), one row per
 * value with a plus to include and a minus to exclude — because it is the same
 * kind of question and the sidebar should not teach a second vocabulary. The
 * chosen rows sit above the fold-away list, so what is being asked for stays
 * visible while the candidates are put away.
 *
 * The section holds no state of its own beyond open/closed: what is chosen is
 * read back from the filter model on every render, so two paths into the same
 * filter (this section and a hand-typed URL) cannot disagree.
 */
import { t } from "@/lib/i18n";
import {
  Button,
  Collapse,
  faChevronDown,
  faChevronRight,
  faSatelliteDish,
  Icon,
  useStashHistory,
} from "@/native/stash";
import { React } from "@/ui/react";
import {
  applyStateSelection,
  type ListFilterModel,
  readStateSelection,
  type StateSelection,
} from "@/features/filter/state/model";
import { setApplyHandler } from "./edit-filter-card";
import { CandidateRows, ChosenRows } from "@/features/filter/state/chooser";

/** The open/closed click, kept where Stash keeps its own sections' state. */
const SECTION_STATE_KEY = "stashDiscoverLiteStateOpen";

export function StateFilterSection(props: {
  filter: ListFilterModel;
}): unknown {
  const history = useStashHistory();
  const openState = React.useState<boolean>(() => {
    const state = history?.location.state;
    const stored = state ? state[SECTION_STATE_KEY] : undefined;
    return typeof stored === "boolean" ? stored : false;
  });
  const open = openState[0];
  const setOpen = openState[1];

  const selection = readStateSelection(props.filter);

  const update = (next: StateSelection): void => {
    if (history) applyStateSelection(props.filter, history, next);
  };

  // The "edit filters" dialog's card holds its own selection, and this section
  // is the one place with the history the filter is written through — the card
  // is a React root outside Stash's router. Registering during the render
  // rather than in an effect is deliberate: the card flushes Apply in a task of
  // its own, and a passive effect may not have run yet when that task fires.
  if (history) {
    setApplyHandler((model, selection) => {
      applyStateSelection(model, history, selection);
    });
  }

  const toggleOpen = (): void => {
    const next = !open;
    setOpen(next);
    // Where Stash records its own sections: survives a reload, and is what
    // makes the section feel like it remembers rather than resetting.
    history?.replace({
      ...history.location,
      state: { ...(history.location.state ?? {}), [SECTION_STATE_KEY]: next },
    });
  };

  return (
    <div className="sidebar-section sidebar-list-filter">
      <div className="collapse-header">
        <Button className="minimal collapse-button" onClick={toggleOpen}>
          <Icon icon={open ? faChevronDown : faChevronRight} fixedWidth />
          <span>{t("sdl.filter.state")}</span>
          <Icon className="sdl-sidebar-mark" icon={faSatelliteDish} />
        </Button>
      </div>

      {/* Outside the collapse, like Stash's own sections: what is asked for
          stays visible while the candidates are folded away. */}
      <ChosenRows selection={selection} onChange={update} />

      <Collapse in={open} mountOnEnter unmountOnExit>
        <div>
          <div className="queryable-candidate-list">
            <CandidateRows selection={selection} onChange={update} />
          </div>
        </div>
      </Collapse>
    </div>
  );
}
