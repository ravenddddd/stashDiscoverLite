// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The search bar: the term, the kind picker, the search button and the
 * advanced panel's toggle.
 */
import { t, tn } from "@/lib/i18n";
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
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { type SearchQuery, searchKindLabel, searchKindOf } from "./query";

export function SearchBar(props: {
  barRef: { current: HTMLDivElement | null };
  inputRef: { current: HTMLInputElement | null };
  value: string;
  candidates: SearchQuery[];
  advancedOpen: boolean;
  onChange(next: string): void;
  onPick(candidate: SearchQuery): void;
  onSubmit(): void;
  onToggleAdvanced(): void;
}): unknown {
  const currentKind = searchKindOf(props.candidates, props.value.trim());
  const label = currentKind
    ? searchKindLabel(currentKind)
    : t("sdl.dialog.search.query.kind.custom");
  return (
    <div className="sdl-search-bar" data-sdl-search-bar="" ref={props.barRef}>
      <div className="clearable-input-group search-term-input">
        <FormControl
          ref={props.inputRef}
          type="text"
          className="clearable-text-field"
          data-sdl-search-input=""
          value={props.value}
          placeholder={`${tn("actions.search")}…`}
          onInput={(event: { target: { value: string } }) =>
            props.onChange(event.target.value)
          }
          onKeyDown={(event: { key: string; preventDefault(): void }) => {
            if (event.key !== "Enter") return;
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
          {props.candidates.map((candidate) => (
            <DropdownItem
              key={`${candidate.kind}-${candidate.q}`}
              className="sdl-search-kind-item"
              active={candidate.q === props.value.trim()}
              title={candidate.q}
              onClick={() => props.onPick(candidate)}
            >
              <span className="sdl-search-kind-label">
                {searchKindLabel(candidate.kind) || candidate.kind}
              </span>
              <span className="text-muted sdl-search-kind-q">
                {candidate.q}
              </span>
            </DropdownItem>
          ))}
        </DropdownMenu>
      </Dropdown>
      <Button variant="primary" onClick={props.onSubmit}>
        <Icon icon={faMagnifyingGlass} className="mr-2" />
        {t("sdl.dialog.search.query.action")}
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
