import { React } from "@/ui/react";
/**
 * The advanced search controls, opened from the search bar.
 *
 * Categories, the indexer filter and the trackers change what Jackett is
 * asked for; the free-only filter, the sort and the page size apply to what
 * comes back. The controls are Bootstrap form elements inside the dialog,
 * with the two long lists as dropdowns that stay open while ticking.
 */
import { t } from "@/lib/i18n";
import {
  Button,
  Dropdown,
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
    <Dropdown autoClose="outside" className="sdr-adv-select">
      <DropdownToggle variant="secondary" size="sm">
        {props.summary}
      </DropdownToggle>
      <DropdownMenu className="sdr-adv-menu">
        <div className="sdr-adv-menu-search">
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
        <div className="sdr-adv-menu-list">
          <FormCheck
            id={`sdr-adv-${props.idPrefix}-all`}
            className="sdr-adv-option"
            type="checkbox"
            checked={allSelected}
            onChange={props.onToggleAll}
            label={t("search.advanced.all")}
          />
          {visible.map((option, index) => (
            <FormCheck
              key={option.value}
              id={`sdr-adv-${props.idPrefix}-${index}`}
              className="sdr-adv-option"
              type="checkbox"
              checked={option.locked || props.selected.includes(option.value)}
              disabled={option.locked}
              onChange={() => props.onSelect(option.value)}
              label={<span title={option.label}>{option.label}</span>}
            />
          ))}
          {!visible.length ? (
            <span className="sdr-adv-empty text-muted">{props.noMatches}</span>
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
  const xxxPressed = props.value.onlyXxx;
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
    <div className="sdr-search-advanced" data-sdr-search-advanced="">
      <div className="sdr-adv-line">
        <span className="sdr-adv-line-title">
          {t("search.advanced.requestFilters")}
        </span>
        <div className="sdr-adv-group">
          <span className="sdr-adv-title">
            {t("search.advanced.categories")}
          </span>
          {props.categoriesLoading && !props.categories.length ? (
            <span className="text-muted sdr-adv-hint">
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
            <span className="text-muted sdr-adv-hint">
              {t("search.advanced.categories.empty")}
            </span>
          )}
        </div>
        <div className="sdr-adv-group">
          <span className="sdr-adv-title">{t("search.advanced.indexers")}</span>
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
            <span className="text-muted sdr-adv-hint">
              {t("search.advanced.indexers.hint")}
            </span>
          )}
        </div>
        <Button
          size="sm"
          variant={xxxPressed ? "primary" : "secondary"}
          data-sdr-quick-xxx=""
          disabled={!xxxPressed && !xxxIds.length}
          title={t("search.advanced.onlyXxx")}
          aria-label={t("search.advanced.onlyXxx")}
          aria-pressed={xxxPressed}
          onClick={() =>
            props.onChange({
              ...props.value,
              onlyXxx: !xxxPressed,
              categories: xxxPressed ? [] : xxxIds,
            })
          }
        >
          {t("search.advanced.onlyXxx")}
        </Button>
      </div>

      <div className="sdr-adv-line">
        <span className="sdr-adv-line-title">
          {t("search.advanced.resultFilters")}
        </span>
        <div className="sdr-adv-group">
          <span className="sdr-adv-title">{t("search.columns")}</span>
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
          data-sdr-only-free=""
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
          data-sdr-only-alive=""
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
          className="sdr-adv-reset"
          onClick={props.onReset}
        >
          {t("search.advanced.reset")}
        </Button>
      </div>
    </div>
  );
}
