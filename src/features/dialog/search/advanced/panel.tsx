/**
 * The advanced search controls, opened from the search bar.
 *
 * The first line picks which indexer and downloader this panel is using; the
 * second changes what the indexer is asked for; the third applies to what
 * comes back. The controls are Bootstrap form elements inside the dialog,
 * with the two long lists as dropdowns that stay open while ticking.
 */
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { t, tn } from "@/lib/i18n";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  FormCheck,
  FormControl,
  Spinner,
} from "@/native/stash";
import { type CategoryOption } from "@/api/caps";
import { type ColumnKey, COLUMN_OPTIONS } from "./columns";
import { isXxxOnly, type SearchAdvanced } from "./model";

export interface IndexerOption {
  id: string;
  name: string;
}

/** One choice on the providers line. */
export interface ProviderChoice {
  type: string;
  name: string;
}

export interface ProviderChoices {
  indexer: ProviderChoice;
  downloader: ProviderChoice;
  indexers: ProviderChoice[];
  downloaders: ProviderChoice[];
  onSwitchIndexer(type: string): void;
  onSwitchDownloader(type: string): void;
}

/** A toggle-shaped button while a list is still being fetched. */
function LoadingMenu(props: { label: string }): unknown {
  return (
    <Dropdown className="sdl-adv-select">
      <DropdownToggle variant="secondary" size="sm" disabled>
        <Spinner animation="border" size="sm" role="status" />
        <span className="ml-2">{props.label}</span>
      </DropdownToggle>
    </Dropdown>
  );
}

/** The picker when its list is empty: "All", disabled, with the reason. */
function EmptyMenu(props: { hint: string }): unknown {
  return (
    <Tip label={props.hint}>
      <Dropdown className="sdl-adv-select">
        <DropdownToggle
          variant="secondary"
          size="sm"
          disabled
          aria-label={props.hint}
        >
          {t("sdl.dialog.search.advanced.all")}
        </DropdownToggle>
      </Dropdown>
    </Tip>
  );
}

/** The indexer or downloader in use, and the other one to switch to. */
function ProviderSwitch(props: {
  label: string;
  current: ProviderChoice;
  choices: ProviderChoice[];
  onPick(type: string): void;
}): unknown {
  return (
    <div className="sdl-adv-provider">
      <span className="sdl-adv-title">{props.label}</span>
      <Dropdown autoClose="outside" className="sdl-adv-select">
        <DropdownToggle variant="secondary" size="sm">
          {props.current.name}
        </DropdownToggle>
        <DropdownMenu className="sdl-adv-menu">
          {props.choices.map((choice) => (
            <DropdownItem
              key={choice.type}
              active={choice.type === props.current.type}
              onSelect={() => {
                if (choice.type !== props.current.type) {
                  props.onPick(choice.type);
                }
              }}
            >
              {choice.name}
            </DropdownItem>
          ))}
        </DropdownMenu>
      </Dropdown>
    </div>
  );
}

function OptionMenu(props: {
  idPrefix: string;
  summary: string;
  options: Array<{ value: string; label: string; locked?: boolean }>;
  selected: string[];
  placeholder: string;
  noMatches: string;
  onSelect(value: string): void;
  onToggleAll(): void;
}): unknown {
  const [query, setQuery] = React.useState("");
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? props.options.filter(
        (option) =>
          option.label.toLowerCase().includes(needle) ||
          option.value.toLowerCase().includes(needle)
      )
    : props.options;
  const allSelected =
    props.options.length > 0 && props.selected.length === props.options.length;

  return (
    <Dropdown autoClose="outside" className="sdl-adv-select">
      <DropdownToggle variant="secondary" size="sm">
        {props.summary}
      </DropdownToggle>
      <DropdownMenu className="sdl-adv-menu">
        <div className="sdl-adv-menu-search">
          <FormControl
            size="sm"
            type="text"
            className="btn-secondary"
            placeholder={props.placeholder}
            value={query}
            onChange={(event: { target: { value: string } }) =>
              setQuery(event.target.value)
            }
            // Typing must not reach the dropdown's own key handling.
            onKeyDown={(event: { stopPropagation(): void }) =>
              event.stopPropagation()
            }
          />
        </div>
        <div className="sdl-adv-menu-list">
          <FormCheck
            id={`sdl-adv-${props.idPrefix}-all`}
            className="sdl-adv-option"
            type="checkbox"
            checked={allSelected}
            onChange={props.onToggleAll}
            label={t("sdl.dialog.search.advanced.all")}
          />
          {visible.map((option, index) => (
            <FormCheck
              key={option.value}
              id={`sdl-adv-${props.idPrefix}-${index}`}
              className="sdl-adv-option"
              type="checkbox"
              checked={option.locked || props.selected.includes(option.value)}
              disabled={option.locked}
              onChange={() => props.onSelect(option.value)}
              label={<span title={option.label}>{option.label}</span>}
            />
          ))}
          {!visible.length ? (
            <span className="sdl-adv-empty text-muted">{props.noMatches}</span>
          ) : null}
        </div>
      </DropdownMenu>
    </Dropdown>
  );
}

export function SearchAdvancedPanel(props: {
  value: SearchAdvanced;
  indexers: IndexerOption[];
  categories: CategoryOption[];
  categoriesLoading: boolean;
  /** The provider's site list is still on its way. */
  indexersLoading: boolean;
  hiddenColumns: ColumnKey[];
  onHiddenColumnsChange(next: ColumnKey[]): void;
  onChange(next: SearchAdvanced): void;
  onReset(): void;
  providers: ProviderChoices;
}): unknown {
  const toggle = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
  // Stash's own word for a box that narrows a list ("Search…").
  const filterPlaceholder = `${tn("actions.search")}…`;

  const summaryOf = (count: number): string =>
    count
      ? t("sdl.dialog.search.advanced.selected", { count })
      : t("sdl.dialog.search.advanced.all");
  const trackerSummary = summaryOf(props.value.indexers.length);
  const categorySummary = summaryOf(props.value.categories.length);
  const categoryOptions = props.categories.map((category) => ({
    value: category.id,
    label: `${category.id} (${category.name})`,
  }));
  // The shortcut mirrors Jackett's 6000-series: every category id that starts
  // with 60 (6000 itself plus 6010..6090 and any custom ids in that space).
  // Pressing it also narrows the picker itself, so only those ids are listed.
  const xxxIds = props.categories
    .filter((category) => category.id.startsWith("60"))
    .map((category) => category.id);
  // The shortcut is on when every chosen category is one of the 60xx ids, so
  // it cannot stay lit while the category picker reads "all".
  const xxxPressed = isXxxOnly(props.value.categories);
  const columnOptions = COLUMN_OPTIONS.map((column) => ({
    value: column.key,
    label: t(column.labelKey),
    locked: column.locked === true,
  }));
  const visibleColumns = COLUMN_OPTIONS.filter(
    (column) => column.locked || !props.hiddenColumns.includes(column.key)
  ).map((column) => column.key);
  // "All" means nothing hidden; once something is, the summary counts the
  // columns still shown — the same "N selected" wording the other pickers use.
  const columnsSummary = props.hiddenColumns.length
    ? t("sdl.dialog.search.advanced.selected", {
        count: visibleColumns.length,
      })
    : t("sdl.dialog.search.advanced.all");
  const hideableColumns = COLUMN_OPTIONS.filter((column) => !column.locked).map(
    (column) => column.key
  );

  return (
    <div className="sdl-search-advanced" data-sdl-search-advanced="">
      <div className="sdl-adv-line sdl-adv-providers">
        <span className="sdl-adv-line-title">
          {t("sdl.dialog.search.advanced.providers.title")}
        </span>
        <ProviderSwitch
          label={t("sdl.general.indexer")}
          current={props.providers.indexer}
          choices={props.providers.indexers}
          onPick={props.providers.onSwitchIndexer}
        />
        <ProviderSwitch
          label={t("sdl.general.downloader")}
          current={props.providers.downloader}
          choices={props.providers.downloaders}
          onPick={props.providers.onSwitchDownloader}
        />
      </div>

      <div className="sdl-adv-line">
        <span className="sdl-adv-line-title">
          {t("sdl.dialog.search.advanced.request.title")}
        </span>
        <div className="sdl-adv-group">
          <span className="sdl-adv-title">
            {t("sdl.dialog.search.advanced.request.categories")}
          </span>
          {props.categoriesLoading && !props.categories.length ? (
            <LoadingMenu
              label={t("sdl.dialog.search.advanced.request.categories")}
            />
          ) : props.categories.length ? (
            <OptionMenu
              idPrefix="categories"
              summary={categorySummary}
              placeholder={filterPlaceholder}
              noMatches={t("sdl.dialog.search.advanced.noMatches")}
              options={categoryOptions}
              selected={props.value.categories}
              onSelect={(id) =>
                props.onChange({
                  ...props.value,
                  categories: toggle(props.value.categories, id),
                })
              }
              onToggleAll={() =>
                props.onChange({
                  ...props.value,
                  categories:
                    props.value.categories.length === props.categories.length
                      ? []
                      : props.categories.map((category) => category.id),
                })
              }
            />
          ) : (
            <EmptyMenu
              hint={t("sdl.dialog.search.advanced.request.categories.empty")}
            />
          )}
        </div>
        <div className="sdl-adv-group">
          <span className="sdl-adv-title">
            {t("sdl.dialog.search.advanced.request.indexers")}
          </span>
          {props.indexersLoading ? (
            <LoadingMenu
              label={t("sdl.dialog.search.advanced.request.indexers")}
            />
          ) : props.indexers.length ? (
            <OptionMenu
              idPrefix="indexers"
              summary={trackerSummary}
              placeholder={filterPlaceholder}
              noMatches={t("sdl.dialog.search.advanced.noMatches")}
              options={props.indexers.map((indexer) => ({
                value: indexer.id,
                label: indexer.name,
              }))}
              selected={props.value.indexers}
              onSelect={(id) =>
                props.onChange({
                  ...props.value,
                  indexers: toggle(props.value.indexers, id),
                })
              }
              onToggleAll={() =>
                props.onChange({
                  ...props.value,
                  indexers:
                    props.value.indexers.length === props.indexers.length
                      ? []
                      : props.indexers.map((indexer) => indexer.id),
                })
              }
            />
          ) : (
            <EmptyMenu
              hint={t("sdl.dialog.search.advanced.request.indexers.empty", {
                provider: props.providers.indexer.name,
              })}
            />
          )}
        </div>
        <Button
          size="sm"
          variant={xxxPressed ? "primary" : "secondary"}
          data-sdl-quick-xxx=""
          disabled={!xxxPressed && !xxxIds.length}
          aria-label={t("sdl.dialog.search.advanced.request.onlyXxx")}
          aria-pressed={xxxPressed}
          onClick={() =>
            props.onChange({
              ...props.value,
              categories: xxxPressed ? [] : xxxIds,
            })
          }
        >
          {t("sdl.dialog.search.advanced.request.onlyXxx")}
        </Button>
      </div>

      <div className="sdl-adv-line">
        <span className="sdl-adv-line-title">
          {t("sdl.dialog.search.advanced.result.title")}
        </span>
        <div className="sdl-adv-group">
          <span className="sdl-adv-title">
            {t("sdl.dialog.search.advanced.result.columns")}
          </span>
          <OptionMenu
            idPrefix="columns"
            summary={columnsSummary}
            placeholder={filterPlaceholder}
            noMatches={t("sdl.dialog.search.advanced.noMatches")}
            options={columnOptions}
            selected={visibleColumns}
            onSelect={(key) =>
              props.onHiddenColumnsChange(
                props.hiddenColumns.includes(key as ColumnKey)
                  ? props.hiddenColumns.filter((column) => column !== key)
                  : [...props.hiddenColumns, key as ColumnKey]
              )
            }
            onToggleAll={() =>
              props.onHiddenColumnsChange(
                props.hiddenColumns.length ? [] : hideableColumns
              )
            }
          />
        </div>
        <Button
          size="sm"
          variant={props.value.onlyFree ? "primary" : "secondary"}
          data-sdl-only-free=""
          aria-pressed={props.value.onlyFree}
          onClick={() =>
            props.onChange({
              ...props.value,
              onlyFree: !props.value.onlyFree,
            })
          }
        >
          {t("sdl.dialog.search.advanced.result.onlyFree")}
        </Button>
        <Button
          size="sm"
          variant={props.value.onlyAlive ? "primary" : "secondary"}
          data-sdl-only-alive=""
          aria-pressed={props.value.onlyAlive}
          onClick={() =>
            props.onChange({
              ...props.value,
              onlyAlive: !props.value.onlyAlive,
            })
          }
        >
          {t("sdl.dialog.search.advanced.result.onlyAlive")}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="sdl-adv-reset"
          onClick={props.onReset}
        >
          {t("sdl.dialog.search.advanced.reset")}
        </Button>
      </div>
    </div>
  );
}
