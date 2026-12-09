/**
 * The state field's sidebar section, on Stash's performer, studio and tag
 * lists.
 *
 * Two value rows, chosen or not: an empty set is no filter, and picking a
 * value shows the entities carrying it. The chosen rows sit above the
 * fold-away list, so what is being asked for stays visible while the
 * candidates are put away.
 *
 * The section holds no state of its own beyond open/closed: what is chosen is
 * read back from the filter model on every render, so two paths into the same
 * filter (this section and a hand-typed URL) cannot disagree. The rows are the
 * native `SidebarListFilter` ones, the same the plugin's own filter sidebar
 * draws, so this section reads like the sections it is mounted among.
 */
import { t } from "@/lib/i18n";
import { faSatelliteDish, Icon, useStashHistory } from "@/native/stash";
import { CollapseButton } from "@/native/components/Shared/CollapseButton";
import { React } from "@/ui/react";
import {
  applyStateSelection,
  type ListFilterModel,
  readStateSelection,
  STATE_VALUES,
  type StateSelection,
  toggleStatusValue,
} from "@/features/filter/state/model";
import { stateValueIcon, stateValueLabel } from "@/features/filter/state/tags";
import {
  CandidateList,
  type Option,
  SelectedList,
} from "@/native/components/List/Filters/SidebarListFilter";
import { setApplyHandler } from "./dialog";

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

  const options: Option[] = STATE_VALUES.map((value) => ({
    id: value,
    label: stateValueLabel(value),
    leading: stateValueIcon(value),
    className: "sdl-filter-row",
  }));
  const chosen = options.filter((option) => selection.includes(option.id));
  const candidates = options.filter((option) => !selection.includes(option.id));
  const toggle = (item: Option): void => {
    update(toggleStatusValue(selection, item.id));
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

  const toggleOpen = (next: boolean): void => {
    setOpen(next);
    // Where Stash records its own sections: survives a reload, and is what
    // makes the section feel like it remembers rather than resetting.
    history?.replace({
      ...history.location,
      state: { ...(history.location.state ?? {}), [SECTION_STATE_KEY]: next },
    });
  };

  return (
    // `outsideCollapse` is Stash's own slot: what is asked for stays visible
    // while the candidates are folded away.
    <CollapseButton
      className="sidebar-section sidebar-list-filter"
      text={
        <>
          <span>{t("sdl.filter.state")}</span>
          <Icon className="sdl-sidebar-mark" icon={faSatelliteDish} />
        </>
      }
      open={open}
      onOpenChanged={toggleOpen}
      outsideCollapse={<SelectedList items={chosen} onUnselect={toggle} />}
      collapseProps={{ mountOnEnter: true, unmountOnExit: true }}
    >
      <CandidateList
        items={candidates}
        onSelect={(item) => toggle(item)}
        singleValue
      />
    </CollapseButton>
  );
}
