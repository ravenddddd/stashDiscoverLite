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
import { t, tn } from "@/lib/i18n";
import {
  Button,
  Collapse,
  faCheckCircle,
  faChevronDown,
  faChevronRight,
  faEyeSlash,
  faMinus,
  faPlus,
  faRss,
  faSatelliteDish,
  faTimesCircle,
  Icon,
  useStashHistory,
} from "@/native/stash";
import { React } from "@/ui/react";
import {
  applyStateSelection,
  type ListFilterModel,
  readStateSelection,
  type StateSelection,
  STATE_VALUES,
  toggleExcluded,
  toggleIncluded,
  withoutModifier,
  withModifier,
} from "./state-filter-model";
import {
  relabelStateTags,
  stateTagLabels,
  stateValueLabel,
} from "./state-filter-tags";

/** The open/closed click, kept where Stash keeps its own sections' state. */
const SECTION_STATE_KEY = "stashDiscoverLiteStateOpen";

/**
 * The glyph a value wears, the same one the buttons and the card marks use.
 *
 * A row carries it for the same reason it carries a label: the value's word in
 * a filter should look like the value's word everywhere else in the plugin.
 */
function valueIcon(value: string): unknown {
  return value === "subscribed" ? faRss : faEyeSlash;
}

/** One option row: a plus, a tick or a cross, the value's mark, then the label. */
function Row(props: {
  label: string;
  state: "candidate" | "included" | "excluded";
  modifier?: boolean;
  /** The value's glyph; the (Any)/(None) rows have none. */
  leading?: unknown;
  onClick: () => void;
  onExclude?: () => void;
}): unknown {
  const selected = props.state !== "candidate";
  const excluded = props.state === "excluded";
  const icon = !selected ? faPlus : excluded ? faTimesCircle : faCheckCircle;
  const labelClass = excluded
    ? "excluded-object-label"
    : selected
      ? "selected-object-label"
      : "unselected-object-label";

  return (
    <li
      className={
        (selected ? "selected-object" : "unselected-object") +
        (props.modifier ? " modifier-object" : "") +
        " sdr-filter-row"
      }
    >
      <a tabIndex={0} onClick={props.onClick}>
        <div className="label-group">
          <Icon
            className={
              "fa-fw " + (excluded ? "exclude-icon" : "include-button")
            }
            icon={icon}
          />
          {props.leading ? (
            <Icon className="fa-fw sdr-filter-leading" icon={props.leading} />
          ) : null}
          <span className={"TruncatedText inline " + labelClass}>
            {props.label}
          </span>
        </div>
        {props.onExclude ? (
          <div>
            <Button
              variant="secondary"
              className="minimal exclude-button"
              title={tn("actions.exclude_lowercase")}
              aria-label={tn("actions.exclude_lowercase")}
              onClick={(event: Event) => {
                event.stopPropagation();
                props.onExclude?.();
              }}
            >
              <Icon className="fa-fw exclude-icon" icon={faMinus} />
            </Button>
          </div>
        ) : null}
      </a>
    </li>
  );
}

/**
 * Stash's own two modifier words, parenthesised the way its sections write them.
 *
 * Read from Stash's catalog rather than copied into ours: the sidebar already
 * says these words in every section above ours, and a second translation of
 * "Any" would only be a second chance to disagree with it.
 */
function anyLabel(): string {
  return `(${tn("criterion_modifier_values.any")})`;
}

function noneLabel(): string {
  return `(${tn("criterion_modifier_values.none")})`;
}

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

  // Stash words a custom-field tag with the raw key ("plugin.stashDiscoverLite
  // .state (custom field) is …"). Everything else about the tag is right, so
  // only the words are replaced, in a layout effect: this is the one moment
  // after Stash has written its tag and before the browser paints it.
  React.useLayoutEffect(() => {
    const labels = stateTagLabels(props.filter);
    if (labels) relabelStateTags(labels);
  });

  const update = (next: StateSelection): void => {
    if (history) applyStateSelection(props.filter, history, next);
  };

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

  const chosen: Array<[string, string]> = selection.included.map((value) => [
    value,
    "included",
  ]);
  const excluded: Array<[string, string]> = selection.excluded.map((value) => [
    value,
    "excluded",
  ]);
  const asked = selection.included.concat(selection.excluded);
  const candidates = STATE_VALUES.filter((value) => !asked.includes(value));

  return (
    <div className="sidebar-section sidebar-list-filter">
      <div className="collapse-header">
        <Button className="minimal collapse-button" onClick={toggleOpen}>
          <Icon icon={open ? faChevronDown : faChevronRight} fixedWidth />
          <span>{t("state.heading")}</span>
          <Icon className="sdr-sidebar-mark" icon={faSatelliteDish} />
        </Button>
      </div>

      {/* Outside the collapse, like Stash's own sections: what is asked for
          stays visible while the candidates are folded away. */}
      {selection.modifier ? (
        <ul className="selected-list">
          <li className="selected-object modifier-object sdr-filter-row">
            <a tabIndex={0} onClick={() => update(withoutModifier(selection))}>
              <div className="label-group">
                <Icon className="fa-fw include-button" icon={faCheckCircle} />
                <span className="TruncatedText inline selected-object-label">
                  {selection.modifier === "any" ? anyLabel() : noneLabel()}
                </span>
              </div>
            </a>
          </li>
        </ul>
      ) : null}
      {chosen.length ? (
        <ul className="selected-list">
          {chosen.map(([value]) => (
            <Row
              key={value}
              label={stateValueLabel(value)}
              state="included"
              leading={valueIcon(value)}
              onClick={() => update(toggleIncluded(selection, value))}
            />
          ))}
        </ul>
      ) : null}
      {excluded.length ? (
        <ul className="selected-list excluded-list">
          {excluded.map(([value]) => (
            <Row
              key={value}
              label={stateValueLabel(value)}
              state="excluded"
              leading={valueIcon(value)}
              onClick={() => update(toggleExcluded(selection, value))}
            />
          ))}
        </ul>
      ) : null}

      <Collapse in={open} mountOnEnter unmountOnExit>
        <div>
          <div className="queryable-candidate-list">
            <ul>
              {/* Only while nothing particular is chosen: a modifier is a
                  statement that no value is being asked for. */}
              {selection.modifier || chosen.length || excluded.length
                ? null
                : [
                    <Row
                      key="any"
                      label={anyLabel()}
                      state="candidate"
                      modifier
                      onClick={() => update(withModifier(selection, "any"))}
                    />,
                    <Row
                      key="none"
                      label={noneLabel()}
                      state="candidate"
                      modifier
                      onClick={() => update(withModifier(selection, "none"))}
                    />,
                  ]}
              {/* (Any) and (None) are answers in themselves — "the field is
                  there" and "it is not" — so no particular value is offered
                  beside them, the same rule Stash's own sections follow. The
                  chosen modifier is drawn above the fold, where a chosen value
                  would be. */}
              {selection.modifier
                ? null
                : candidates.map((value) => (
                    <Row
                      key={value}
                      label={stateValueLabel(value)}
                      state="candidate"
                      leading={valueIcon(value)}
                      onClick={() => update(toggleIncluded(selection, value))}
                      onExclude={() => update(toggleExcluded(selection, value))}
                    />
                  ))}
            </ul>
          </div>
        </div>
      </Collapse>
    </div>
  );
}
