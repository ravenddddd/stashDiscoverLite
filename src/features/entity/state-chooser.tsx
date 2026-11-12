// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The state picker's rows, shared by the sidebar section and the filter
 * dialog's card.
 *
 * Two shapes, drawn the way Stash draws its own valued filters: a chosen list
 * above (the modifier, then the included and excluded values) and a candidate
 * list below with (Any), (None) and the values that are not chosen yet. The two
 * surfaces differ only in what holds the selection — the list's filter model in
 * one, the card's working copy in the other — so the rows take a selection and
 * a change handler, and nothing else.
 */
import { tn } from "@/lib/i18n";
import {
  Button,
  faCheckCircle,
  faEyeSlash,
  faMinus,
  faPlus,
  faRss,
  faTimesCircle,
  Icon,
} from "@/native/stash";
import { React } from "@/ui/react";
import {
  type StateSelection,
  STATE_VALUES,
  toggleExcluded,
  toggleIncluded,
  withoutModifier,
  withModifier,
} from "./state-filter-model";
import { stateValueLabel } from "./state-filter-tags";

/**
 * The glyph a value wears, the same one the buttons and the card marks use.
 *
 * A row carries it for the same reason it carries a label: the value's word in
 * a filter should look like the value's word everywhere else in the plugin.
 */
export function valueIcon(value: string): unknown {
  return value === "subscribed" ? faRss : faEyeSlash;
}

/**
 * Stash's own two modifier words, parenthesised the way its sections write them.
 *
 * Read from Stash's catalog rather than copied into ours: the sidebar already
 * says these words in every section above ours, and a second translation of
 * "Any" would only be a second chance to disagree with it.
 */
export function anyLabel(): string {
  return `(${tn("criterion_modifier_values.any")})`;
}

export function noneLabel(): string {
  return `(${tn("criterion_modifier_values.none")})`;
}

/**
 * One option row.
 *
 * Two markups, because the two hosts style different classes: the sidebar's
 * rows use `.label-group` and a truncating label, Stash's dialog rows use a
 * plain `<div>` and the label classes its own `SelectableFilter` draws. The
 * rest — the plus/tick/cross, the value's glyph, the exclude button — is the
 * same row.
 */
export function Row(props: {
  label: string;
  state: "candidate" | "included" | "excluded";
  modifier?: boolean;
  /** The value's glyph; the (Any)/(None) rows have none. */
  leading?: unknown;
  /** Which host's markup to draw. */
  variant?: "sidebar" | "dialog";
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
  const dialog = props.variant === "dialog";

  const excludeButton = props.onExclude ? (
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
      {dialog ? (
        <span className="exclude-button-text">
          {tn("actions.exclude_lowercase")}
        </span>
      ) : null}
      <Icon className="fa-fw exclude-icon" icon={faMinus} />
    </Button>
  ) : null;

  const body = (
    <a tabIndex={0} onClick={props.onClick}>
      <div className={dialog ? undefined : "label-group"}>
        <Icon
          className={"fa-fw " + (excluded ? "exclude-icon" : "include-button")}
          icon={icon}
        />
        {props.leading ? (
          <Icon className="fa-fw sdl-filter-leading" icon={props.leading} />
        ) : null}
        <span
          className={dialog ? labelClass : "TruncatedText inline " + labelClass}
        >
          {props.label}
        </span>
      </div>
      {/* Stash's own rows always carry this second box: empty on a chosen row,
          the exclude button on a candidate that allows excluding. */}
      <div>{selected ? null : excludeButton}</div>
    </a>
  );

  return (
    <li
      className={
        (selected ? "selected-object" : "unselected-object") +
        (props.modifier ? " modifier-object" : "") +
        (dialog ? "" : " sdl-filter-row")
      }
    >
      {body}
    </li>
  );
}

/**
 * The dialog card's rows, in the markup Stash's own `SelectableFilter` draws:
 * one list, the chosen and excluded entries first, then (Any)/(None) while
 * nothing particular is chosen, then the values still available.
 */
export function DialogRows(props: {
  selection: StateSelection;
  onChange(next: StateSelection): void;
}): unknown {
  const { selection, onChange } = props;
  const known = (value: string): boolean =>
    STATE_VALUES.some((one) => one === value);
  const chosen = selection.included.filter(known);
  const excluded = selection.excluded.filter(known);
  const quiet =
    !!selection.modifier ||
    selection.included.length > 0 ||
    selection.excluded.length > 0;

  return (
    <div className="selectable-filter">
      <ul>
        {selection.modifier ? (
          <Row
            variant="dialog"
            modifier
            state="included"
            label={selection.modifier === "any" ? anyLabel() : noneLabel()}
            onClick={() => onChange(withoutModifier(selection))}
          />
        ) : null}
        {chosen.map((value) => (
          <Row
            key={"in-" + value}
            variant="dialog"
            state="included"
            label={stateValueLabel(value)}
            leading={valueIcon(value)}
            onClick={() => onChange(toggleIncluded(selection, value))}
          />
        ))}
        {excluded.map((value) => (
          <li key={"ex-" + value} className="excluded-object">
            <Row
              variant="dialog"
              state="excluded"
              label={stateValueLabel(value)}
              leading={valueIcon(value)}
              onClick={() => onChange(toggleExcluded(selection, value))}
            />
          </li>
        ))}
        {quiet
          ? null
          : [
              <Row
                key="any"
                variant="dialog"
                modifier
                state="candidate"
                label={anyLabel()}
                onClick={() => onChange(withModifier(selection, "any"))}
              />,
              <Row
                key="none"
                variant="dialog"
                modifier
                state="candidate"
                label={noneLabel()}
                onClick={() => onChange(withModifier(selection, "none"))}
              />,
            ]}
        {selection.modifier
          ? null
          : STATE_VALUES.filter(
              (value) =>
                !selection.included.includes(value) &&
                !selection.excluded.includes(value)
            ).map((value) => (
              <Row
                key={value}
                variant="dialog"
                state="candidate"
                label={stateValueLabel(value)}
                leading={valueIcon(value)}
                onClick={() => onChange(toggleIncluded(selection, value))}
                onExclude={() => onChange(toggleExcluded(selection, value))}
              />
            ))}
      </ul>
    </div>
  );
}

/** What is being asked for: the modifier row, then the chosen values. */
export function ChosenRows(props: {
  selection: StateSelection;
  onChange(next: StateSelection): void;
}): unknown {
  const { selection, onChange } = props;
  const known = (value: string): boolean =>
    STATE_VALUES.some((one) => one === value);
  const chosen = selection.included.filter(known);
  const excluded = selection.excluded.filter(known);

  return (
    <>
      {selection.modifier ? (
        <ul className="selected-list">
          <li className="selected-object modifier-object sdl-filter-row">
            <a
              tabIndex={0}
              onClick={() => onChange(withoutModifier(selection))}
            >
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
          {chosen.map((value) => (
            <Row
              key={value}
              label={stateValueLabel(value)}
              state="included"
              leading={valueIcon(value)}
              onClick={() => onChange(toggleIncluded(selection, value))}
            />
          ))}
        </ul>
      ) : null}
      {excluded.length ? (
        <ul className="selected-list excluded-list">
          {excluded.map((value) => (
            <Row
              key={value}
              label={stateValueLabel(value)}
              state="excluded"
              leading={valueIcon(value)}
              onClick={() => onChange(toggleExcluded(selection, value))}
            />
          ))}
        </ul>
      ) : null}
    </>
  );
}

/**
 * What can be asked for: (Any), (None), and the values not chosen yet.
 *
 * The modifier rows appear only while nothing particular is chosen — a modifier
 * is a statement that no value is being asked for — and the value rows not at
 * all while one is, the same rule Stash's own valued sections follow.
 */
export function CandidateRows(props: {
  selection: StateSelection;
  onChange(next: StateSelection): void;
}): unknown {
  const { selection, onChange } = props;
  const asked = selection.included.concat(selection.excluded);
  const candidates = STATE_VALUES.filter((value) => !asked.includes(value));
  const quiet =
    !!selection.modifier ||
    selection.included.length > 0 ||
    selection.excluded.length > 0;

  return (
    <ul>
      {quiet
        ? null
        : [
            <Row
              key="any"
              label={anyLabel()}
              state="candidate"
              modifier
              onClick={() => onChange(withModifier(selection, "any"))}
            />,
            <Row
              key="none"
              label={noneLabel()}
              state="candidate"
              modifier
              onClick={() => onChange(withModifier(selection, "none"))}
            />,
          ]}
      {selection.modifier
        ? null
        : candidates.map((value) => (
            <Row
              key={value}
              label={stateValueLabel(value)}
              state="candidate"
              leading={valueIcon(value)}
              onClick={() => onChange(toggleIncluded(selection, value))}
              onExclude={() => onChange(toggleExcluded(selection, value))}
            />
          ))}
    </ul>
  );
}
