import { React } from "@/ui/react";
/**
 * The advanced search controls, opened from the search bar.
 *
 * The first line picks which indexer and downloader this panel is using; the
 * second changes what the indexer is asked for; the third applies to what
 * comes back. The controls are Bootstrap form elements inside the dialog,
 * with the two long lists as dropdowns that stay open while ticking.
 */
import { t } from "@/lib/i18n";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  FormCheck,
  FormControl,
} from "@/native/stash";
import { type CategoryOption } from "@/api/caps";
import { type ColumnKey, COLUMN_OPTIONS } from "../search-columns";
import { type SearchAdvanced } from "../search-advanced";

export interface IndexerOption {
  id: string;
  name: string;
}

/** One choice on the "this search uses" line. */
export interface ProviderChoice {
  type: string;
  name: string;
  status: "on" | "off" | "missing";
}

export interface ProviderUsage {
  indexer: ProviderChoice;
  downloader: ProviderChoice;
  indexers: ProviderChoice[];
  downloaders: ProviderChoice[];
  onSwitchIndexer(type: string): void;
  onSwitchDownloader(type: string): void;
}

const STATUS_WORDS: Record<ProviderChoice["status"], string> = {
  on: "search.advanced.statusOn",
  off: "search.advanced.statusOff",
  missing: "search.advanced.statusMissing",
};

/** Stash's Bootstrap hue for the one status that has a colour. */
const STATUS_HUE: Record<ProviderChoice["status"], string> = {
  on: " bg-success",
  off: "",
  missing: "",
};

function StatusDot(props: { status: ProviderChoice["status"] }): unknown {
  const word = t(STATUS_WORDS[props.status]);
  return (
    <span
      className={`sdl-adv-dot sdl-adv-dot-${props.status}${STATUS_HUE[props.status]}`}
      title={word}
      aria-label={word}
    />
  );
}

/** The indexer or downloader in use, and the other one to switch to. */
function ProviderSwitch(props: {
  idPrefix: string;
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
          <span>{props.current.name}</span>
          <StatusDot status={props.current.status} />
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
              <span>{choice.name}</span>
              <StatusDot status={choice.status} />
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
            label={t("search.advanced.all")}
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
  hiddenColumns: ColumnKey[];
  onHiddenColumnsChange(next: ColumnKey[]): void;
  onChange(next: SearchAdvanced): void;
  onReset(): void;
  usage: ProviderUsage;
}): unknown {
  const toggle = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((item) => item !== id) : [...list, id];

  const trackerSummary = props.value.indexers.length
    ? t("search.advanced.selected", { count: props.value.indexers.length })
    : t("search.advanced.all");
  const categorySummary = props.value.categories.length
    ? t("search.advanced.selected", { count: props.value.categories.length })
    : t("search.advanced.all");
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
  const xxxPressed =
    props.value.categories.length > 0 &&
    props.value.categories.every((id) => id.startsWith("60"));
  const columnsSummary = props.hiddenColumns.length
    ? t("search.columns.hidden", { count: props.hiddenColumns.length })
    : t("search.advanced.all");
  const columnOptions = COLUMN_OPTIONS.map((column) => ({
    value: column.key,
    label: t(column.labelKey),
    locked: column.locked === true,
  }));
  const visibleColumns = COLUMN_OPTIONS.filter(
    (column) => column.locked || !props.hiddenColumns.includes(column.key)
  ).map((column) => column.key);
  const hideableColumns = COLUMN_OPTIONS.filter((column) => !column.locked).map(
    (column) => column.key
  );

  return (
    <div className="sdl-search-advanced" data-sdl-search-advanced="">
      <div className="sdl-adv-line sdl-adv-usage">
        <span className="sdl-adv-line-title">{t("search.advanced.usage")}</span>
        <ProviderSwitch
          idPrefix="indexer-provider"
          label={t("search.advanced.indexerProvider")}
          current={props.usage.indexer}
          choices={props.usage.indexers}
          onPick={props.usage.onSwitchIndexer}
        />
        <ProviderSwitch
          idPrefix="downloader-provider"
          label={t("search.advanced.downloaderProvider")}
          current={props.usage.downloader}
          choices={props.usage.downloaders}
          onPick={props.usage.onSwitchDownloader}
        />
      </div>

      <div className="sdl-adv-line">
        <span className="sdl-adv-line-title">
          {t("search.advanced.requestFilters")}
        </span>
        <div className="sdl-adv-group">
          <span className="sdl-adv-title">
            {t("search.advanced.categories")}
          </span>
          {props.categoriesLoading && !props.categories.length ? (
            <span className="text-muted sdl-adv-hint">
              {t("search.advanced.loading")}
            </span>
          ) : props.categories.length ? (
            <OptionMenu
              idPrefix="categories"
              summary={categorySummary}
              placeholder={t("search.advanced.filter")}
              noMatches={t("search.advanced.noMatches")}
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
            <span className="text-muted sdl-adv-hint">
              {t("search.advanced.categories.empty")}
            </span>
          )}
        </div>
        <div className="sdl-adv-group">
          <span className="sdl-adv-title">{t("search.advanced.indexers")}</span>
          {props.indexers.length ? (
            <OptionMenu
              idPrefix="indexers"
              summary={trackerSummary}
              placeholder={t("search.advanced.filter")}
              noMatches={t("search.advanced.noMatches")}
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
            <span className="text-muted sdl-adv-hint">
              {t("search.advanced.indexers.hint", {
                provider: props.usage.indexer.name,
              })}
            </span>
          )}
        </div>
        <Button
          size="sm"
          variant={xxxPressed ? "primary" : "secondary"}
          data-sdl-quick-xxx=""
          disabled={!xxxPressed && !xxxIds.length}
          aria-label={t("search.advanced.onlyXxx")}
          aria-pressed={xxxPressed}
          onClick={() =>
            props.onChange({
              ...props.value,
              categories: xxxPressed ? [] : xxxIds,
            })
          }
        >
          {t("search.advanced.onlyXxx")}
        </Button>
      </div>

      <div className="sdl-adv-line">
        <span className="sdl-adv-line-title">
          {t("search.advanced.resultFilters")}
        </span>
        <div className="sdl-adv-group">
          <span className="sdl-adv-title">{t("search.columns")}</span>
          <OptionMenu
            idPrefix="columns"
            summary={columnsSummary}
            placeholder={t("search.advanced.filter")}
            noMatches={t("search.advanced.noMatches")}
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
          {t("search.advanced.onlyFree")}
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
          {t("search.advanced.onlyAlive")}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="sdl-adv-reset"
          onClick={props.onReset}
        >
          {t("search.advanced.reset")}
        </Button>
      </div>
    </div>
  );
}
