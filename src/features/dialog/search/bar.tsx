/**
 * The search bar: the term, the kind picker, the search button and the
 * advanced panel's toggle.
 */
import { t } from "@/lib/i18n";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  FormControl,
  Icon,
  faFilter,
  faMagnifyingGlass,
  faThumbtack,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import {
  type SearchKind,
  type SearchQuery,
  searchKindLabel,
  searchKindOf,
} from "./query";

/** The kinds the bar always lists, in display order. */
const KIND_ORDER: SearchKind[] = ["title", "code", "date"];

export function SearchBar(props: {
  barRef: { current: HTMLDivElement | null };
  inputRef: { current: HTMLInputElement | null };
  value: string;
  candidates: SearchQuery[];
  defaultKind: SearchKind;
  advancedOpen: boolean;
  onChange(next: string): void;
  onPick(candidate: SearchQuery): void;
  onSubmit(): void;
  onToggleAdvanced(): void;
  onSetDefaultKind(kind: SearchKind): void;
}): unknown {
  const [composing, setComposing] = React.useState(false);
  const currentKind = searchKindOf(props.candidates, props.value.trim());
  const label = currentKind ? searchKindLabel(currentKind) : t("native.custom");
  return (
    <div className="sdl-search-bar" data-sdl-search-bar="" ref={props.barRef}>
      <div className="clearable-input-group search-term-input">
        <FormControl
          ref={props.inputRef}
          type="text"
          className="clearable-text-field"
          data-sdl-search-input=""
          value={props.value}
          placeholder={`${t("native.actions.search")}…`}
          onInput={(event: { target: { value: string } }) =>
            props.onChange(event.target.value)
          }
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onKeyDown={(event: {
            key: string;
            nativeEvent?: { isComposing?: boolean };
            preventDefault(): void;
          }) => {
            if (event.key !== "Enter") return;
            // Enter that commits an IME candidate is not a submit.
            if (composing || event.nativeEvent?.isComposing) return;
            event.preventDefault();
            props.onSubmit();
          }}
        />
      </div>
      <Dropdown className="sdl-search-kind">
        <DropdownToggle variant="secondary" data-sdl-search-kind="">
          {label}
        </DropdownToggle>
        <DropdownMenu className="sdl-search-kind-menu">
          {KIND_ORDER.map((kind) => {
            const candidate = props.candidates.find(
              (item) => item.kind === kind
            );
            const pinned = props.defaultKind === kind;
            return (
              <DropdownItem
                key={kind}
                className={`sdl-search-kind-item${
                  candidate ? "" : " sdl-search-kind-unavailable"
                }`}
                active={candidate ? candidate.q === props.value.trim() : false}
                title={candidate?.q}
                aria-disabled={!candidate}
                onClick={() => {
                  if (candidate) props.onPick(candidate);
                }}
              >
                <span className="sdl-search-kind-label">
                  {searchKindLabel(kind)}
                </span>
                <span className="text-muted sdl-search-kind-q">
                  {candidate?.q ?? ""}
                </span>
                <Button
                  variant="minimal"
                  className="sdl-search-kind-pin"
                  aria-label={t("native.actions.set_as_default")}
                  onClick={(event: {
                    stopPropagation(): void;
                    preventDefault(): void;
                  }) => {
                    event.stopPropagation();
                    event.preventDefault();
                    props.onSetDefaultKind(kind);
                  }}
                >
                  <Icon icon={faThumbtack} className={pinned ? "" : "tilted"} />
                </Button>
              </DropdownItem>
            );
          })}
        </DropdownMenu>
      </Dropdown>
      <Button variant="primary" onClick={props.onSubmit}>
        <Icon icon={faMagnifyingGlass} className="mr-2" />
        {t("native.actions.search")}
      </Button>
      <Tip label={t("sdl.dialog.search.advanced")}>
        <Button
          variant="secondary"
          active={props.advancedOpen}
          aria-label={t("sdl.dialog.search.advanced")}
          aria-expanded={props.advancedOpen}
          onClick={props.onToggleAdvanced}
        >
          <Icon icon={faFilter} />
        </Button>
      </Tip>
    </div>
  );
}
