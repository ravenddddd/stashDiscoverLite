/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/SidebarListFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash and ../Sidebar; props are typed plainly;
 * `useDebounce` is the bridge's; the touch check is a media query; the
 * selected label is Stash's block-level `TruncatedText` (the inline variant
 * is not copied anywhere in the plugin). The library cloud and its "not in
 * library" sentence, the `leading` glyph and `defaultOpen` are the plugin's
 * additions: the catalog knows a row's library state and can draw a valued
 * option's icon.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { t } from "@/lib/i18n";
import {
  Button,
  faCheckCircle,
  faMinus,
  faPlus,
  faCloud,
  faTimesCircle,
  faTimesCircleRegular,
  Icon,
  React,
  useDebounce,
  useFocus,
  useIntl,
} from "../../../stash";
import { ClearableInput } from "../../Shared/ClearableInput";
import { SidebarSection } from "../../Shared/Sidebar";
import { TruncatedText } from "../../Shared/TruncatedText";
import { keyboardClickHandler } from "../../../utils/keyboard";

function isTouch(): boolean {
  try {
    return !!window.matchMedia?.("(hover: none) and (pointer: coarse)").matches;
  } catch {
    return false;
  }
}

export type Option<T = unknown> = {
  id: string;
  className?: string;
  value?: T;
  label: string;
  canExclude?: boolean; // defaults to true
  /** False when the entity exists only on the source (draws a cloud). */
  inLibrary?: boolean;
  /** A glyph beside the label (a valued criterion's own icon). */
  leading?: unknown;
};

function SelectedItem(props: {
  className?: string;
  label: string;
  excluded?: boolean;
  inLibrary?: boolean;
  leading?: unknown;
  onClick: () => void;
  modifier?: boolean;
}): unknown {
  const [hovered, setHovered] = React.useState(false);
  const excluded = props.excluded === true;
  const iconClassName = excluded ? "exclude-icon" : "include-button";
  const labelClassName = excluded
    ? "excluded-object-label"
    : "selected-object-label";

  return (
    <li
      className={`selected-object ${props.className ?? ""}${
        props.modifier ? " modifier-object" : ""
      }`}
    >
      <a
        onClick={() => props.onClick()}
        onKeyDown={keyboardClickHandler(() => props.onClick())}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        tabIndex={0}
      >
        <div className="label-group">
          <Icon
            className={`fa-fw ${iconClassName}`}
            icon={
              hovered
                ? faTimesCircleRegular
                : excluded
                  ? faTimesCircle
                  : faCheckCircle
            }
          />
          {props.leading ? (
            <Icon className="fa-fw sdl-filter-leading" icon={props.leading} />
          ) : null}
          <TruncatedText className={labelClassName} text={props.label} />
        </div>
      </a>
    </li>
  );
}

function CandidateItem(props: {
  className?: string;
  onSelect: (exclude: boolean) => void;
  label: string;
  inLibrary?: boolean;
  leading?: unknown;
  canExclude?: boolean;
  modifier?: boolean;
  singleValue?: boolean;
}): unknown {
  const singleValueClass = props.singleValue ? "single-value" : "";

  return (
    <li
      className={`unselected-object ${props.className ?? ""}${
        props.modifier ? " modifier-object" : ""
      }`}
    >
      <a
        onClick={() => props.onSelect(false)}
        onKeyDown={keyboardClickHandler(() => props.onSelect(false))}
        tabIndex={0}
      >
        <div className="label-group">
          <Icon
            className={`fa-fw include-button ${singleValueClass}`}
            icon={faPlus}
          />
          {props.leading ? (
            <Icon className="fa-fw sdl-filter-leading" icon={props.leading} />
          ) : null}
          {/* Only an entity picker knows the library state; a plain option
              list (the performer's gender) keeps the label aligned with the
              selected rows instead of reserving a cloud's width. */}
          {props.inLibrary !== undefined ? (
            <Icon
              className={`sdl-cloud${
                props.inLibrary === false ? "" : " sdl-cloud-empty"
              }`}
              icon={faCloud}
              title={
                props.inLibrary === false ? t("sdl.filter.library.missing") : ""
              }
            />
          ) : null}
          <TruncatedText
            className="unselected-object-label"
            text={props.label}
          />
        </div>
        <div>
          {props.canExclude ? (
            <Button
              onClick={(event: { stopPropagation(): void }) => {
                event.stopPropagation();
                props.onSelect(true);
              }}
              onKeyDown={(event: { stopPropagation(): void }) =>
                event.stopPropagation()
              }
              className="minimal exclude-button"
            >
              <span className="exclude-button-text">exclude</span>
              <Icon
                className={`fa-fw exclude-icon ${singleValueClass}`}
                icon={faMinus}
              />
            </Button>
          ) : null}
        </div>
      </a>
    </li>
  );
}

export function SelectedList(props: {
  items: Option[];
  onUnselect: (item: Option) => void;
  excluded?: boolean;
}): unknown {
  if (props.items.length === 0) return null;

  return (
    <ul className={`selected-list${props.excluded ? " excluded-list" : ""}`}>
      {props.items.map((item) => (
        <SelectedItem
          key={item.id}
          className={item.className}
          label={item.label}
          excluded={props.excluded}
          inLibrary={item.inLibrary}
          leading={item.leading}
          onClick={() => props.onUnselect(item)}
        />
      ))}
    </ul>
  );
}

function QueryField(props: {
  focus: [{ current: HTMLInputElement | null }, () => void];
  value: string;
  setValue: (query: string) => void;
  onEnter?: () => void;
}): unknown {
  const intl = useIntl();
  const [displayQuery, setDisplayQuery] = React.useState(props.value);
  const debouncedSetQuery = useDebounce(props.setValue, 250);

  React.useEffect(() => {
    setDisplayQuery(props.value);
  }, [props.value]);

  return (
    <ClearableInput
      focus={props.focus}
      value={displayQuery}
      setValue={(value: string) => {
        setDisplayQuery(value);
        debouncedSetQuery(value);
      }}
      placeholder={`${intl.formatMessage({ id: "actions.search" })}…`}
      onEnter={props.onEnter}
    />
  );
}

export function CandidateList(props: {
  items: Option[];
  onSelect: (item: Option, exclude: boolean) => void;
  canExclude?: boolean;
  singleValue?: boolean;
  inputFocus?: [{ current: HTMLInputElement | null }, () => void];
  query?: string;
  setQuery?: (query: string) => void;
  onEnter?: () => void;
}): unknown {
  const showQueryField =
    props.inputFocus !== undefined &&
    props.query !== undefined &&
    props.setQuery !== undefined;

  return (
    <div className="queryable-candidate-list">
      {showQueryField ? (
        <QueryField
          focus={props.inputFocus!}
          value={props.query!}
          setValue={(value) => props.setQuery?.(value)}
          onEnter={props.onEnter}
        />
      ) : null}
      <ul>
        {props.items.map((item) => (
          <CandidateItem
            key={item.id}
            className={item.className}
            onSelect={(exclude) => props.onSelect(item, exclude)}
            label={item.label}
            inLibrary={item.inLibrary}
            leading={item.leading}
            canExclude={props.canExclude && (item.canExclude ?? true)}
            singleValue={props.singleValue}
          />
        ))}
      </ul>
    </div>
  );
}

export function SidebarListFilter(props: {
  title: unknown;
  selected: Option[];
  excluded?: Option[];
  candidates: Option[];
  modifierCandidates?: Option[];
  singleValue?: boolean;
  onSelect: (item: Option, exclude: boolean) => void;
  onUnselect: (item: Option, exclude: boolean) => void;
  canExclude?: boolean;
  query?: string;
  setQuery?: (query: string) => void;
  preSelected?: unknown;
  postSelected?: unknown;
  preCandidates?: unknown;
  postCandidates?: unknown;
  onOpen?: () => void;
  defaultOpen?: boolean;
  sectionID?: string;
}): unknown {
  const inputFocus = useFocus();

  function focusInput(): void {
    if (!isTouch()) inputFocus[1]();
  }

  const items = props.modifierCandidates
    ? [...props.modifierCandidates, ...props.candidates]
    : props.candidates;

  function onEnter(): void {
    if (props.candidates.length === 1) {
      props.onSelect(props.candidates[0]!, false);
      props.setQuery?.("");
    }
  }

  return (
    <SidebarSection
      className="sidebar-list-filter"
      text={props.title}
      onOpen={props.onOpen}
      defaultOpen={props.defaultOpen}
      sectionID={props.sectionID}
      outsideCollapse={
        <>
          {props.preSelected ? (
            <div className="extra">{props.preSelected}</div>
          ) : null}
          <SelectedList
            items={props.selected}
            onUnselect={(item) => {
              props.onUnselect(item, false);
              focusInput();
            }}
          />
          {props.excluded ? (
            <SelectedList
              items={props.excluded}
              onUnselect={(item) => {
                props.onUnselect(item, true);
                focusInput();
              }}
              excluded
            />
          ) : null}
          {props.postSelected ? (
            <div className="extra">{props.postSelected}</div>
          ) : null}
        </>
      }
    >
      {props.preCandidates ? (
        <div className="extra">{props.preCandidates}</div>
      ) : null}
      <CandidateList
        items={items}
        onSelect={(item, exclude) => {
          props.onSelect(item, exclude);
          props.setQuery?.("");
          focusInput();
        }}
        canExclude={props.canExclude}
        inputFocus={inputFocus}
        query={props.query}
        setQuery={props.setQuery}
        singleValue={props.singleValue}
        onEnter={onEnter}
      />
      {props.postCandidates ? (
        <div className="extra">{props.postCandidates}</div>
      ) : null}
    </SidebarSection>
  );
}
