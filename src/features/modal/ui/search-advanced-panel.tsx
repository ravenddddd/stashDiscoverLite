// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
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
import { Dropdown, DropdownMenu, DropdownToggle } from "@/native/stash";
import {
  CATEGORY_OPTIONS,
  PAGE_SIZES,
  type SearchAdvanced,
} from "../search-advanced";

export interface IndexerOption {
  id: string;
  name: string;
}

function OptionMenu(props: {
  summary: string;
  options: Array<{ value: string; label: string }>;
  selected: string[];
  single?: boolean;
  onSelect(value: string): void;
  onToggleAll?(): void;
}): unknown {
  return (
    <Dropdown autoClose="outside" className="sdr-adv-select">
      <DropdownToggle variant="secondary" size="sm">
        {props.summary}
      </DropdownToggle>
      <DropdownMenu>
        {props.onToggleAll ? (
          <label className="dropdown-item sdr-adv-item">
            <input
              type="checkbox"
              className="form-check-input"
              checked={props.selected.length === props.options.length}
              onChange={props.onToggleAll}
            />
            <span>{t("search.advanced.all")}</span>
          </label>
        ) : null}
        {props.options.map((option) => (
          <label key={option.value} className="dropdown-item sdr-adv-item">
            <input
              type={props.single ? "radio" : "checkbox"}
              className="form-check-input"
              checked={props.selected.includes(option.value)}
              onChange={() => props.onSelect(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </DropdownMenu>
    </Dropdown>
  );
}

export function SearchAdvancedPanel(props: {
  value: SearchAdvanced;
  indexers: IndexerOption[];
  onChange(next: SearchAdvanced): void;
  onReset(): void;
}): unknown {
  const toggle = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((item) => item !== id) : [...list, id];

  const trackerSummary = props.value.indexers.length
    ? t("search.advanced.selected", { count: props.value.indexers.length })
    : t("search.advanced.all");

  return (
    <div className="sdr-search-advanced" data-sdr-search-advanced="">
      <div className="sdr-adv-group">
        <span className="sdr-adv-title">{t("search.advanced.categories")}</span>
        <div className="sdr-adv-options">
          {CATEGORY_OPTIONS.map((option) => (
            <label key={option.id} className="form-check form-check-inline">
              <input
                type="checkbox"
                className="form-check-input"
                checked={props.value.categories.includes(option.id)}
                onChange={() =>
                  props.onChange({
                    ...props.value,
                    categories: toggle(props.value.categories, option.id),
                  })
                }
              />
              <span className="form-check-label">{t(option.labelKey)}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="sdr-adv-group">
        <span className="sdr-adv-title">{t("search.advanced.indexers")}</span>
        {props.indexers.length ? (
          <OptionMenu
            summary={trackerSummary}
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

      <div className="sdr-adv-row">
        <label className="form-check">
          <input
            type="checkbox"
            className="form-check-input"
            checked={props.value.onlyFree}
            onChange={() =>
              props.onChange({
                ...props.value,
                onlyFree: !props.value.onlyFree,
              })
            }
          />
          <span className="form-check-label">
            {t("search.advanced.onlyFree")}
          </span>
        </label>
        <label className="sdr-adv-page">
          <span className="sdr-adv-title">{t("search.advanced.pageSize")}</span>
          <select
            className="form-select form-select-sm"
            value={props.value.pageSize}
            onChange={(event: { target: { value: string } }) =>
              props.onChange({
                ...props.value,
                pageSize: Number(event.target.value),
              })
            }
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-sm btn-secondary"
          onClick={props.onReset}
        >
          {t("search.advanced.reset")}
        </button>
      </div>
    </div>
  );
}
