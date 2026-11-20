// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Stash's multi-value picker, as Stash ships it.
 *
 * The host exposes react-select (`PluginApi.libraries.ReactSelect`), the same
 * component every entity edit form uses, so this is not a lookalike: the
 * `react-select` class prefix picks up Stash's own styles, a picked value
 * leaves the menu (react-select's default), and the input filters as it
 * types. An option another record owns is left out of the list.
 *
 * A host without the library (a unit test, an older Stash) falls back to the
 * plain multiple `<select>` rather than rendering nothing.
 */
import { FormControl, reactSelect } from "@/native/stash";
import { React } from "@/ui/react";

export interface MultiOption {
  id: string;
  name: string;
}

interface SelectOption {
  value: string;
  label: string;
}

export function MultiSelect(props: {
  options: ReadonlyArray<MultiOption>;
  value: readonly string[];
  onChange(next: string[]): void;
  placeholder?: string;
  /** Why an option cannot be picked here; undefined means pickable. */
  disabledHint?(id: string): string | undefined;
  /** At most this many values; a new pick replaces the oldest. */
  limit?: number;
}): unknown {
  const Select = reactSelect();
  const chosen = props.value;
  const byId = new Map(props.options.map((option) => [option.id, option]));
  // An option another record owns is not offered at all, the way a native
  // picker only lists what this record may pick.
  const options: SelectOption[] = props.options
    .filter((option) => !props.disabledHint?.(option.id))
    .map((option) => ({ value: option.id, label: option.name }));
  const value: SelectOption[] = chosen.map((id) => ({
    value: id,
    label: byId.get(id)?.name ?? id,
  }));

  const apply = (ids: string[]): void => {
    const next = props.limit && props.limit > 0 ? ids.slice(-props.limit) : ids;
    props.onChange(next);
  };

  if (!Select) {
    return (
      <FormControl
        className="input-control"
        as="select"
        multiple
        value={[...chosen]}
        onChange={(event: Event) => {
          const selected = Array.from(
            (event.target as HTMLSelectElement).selectedOptions
          ).map((option) => option.value);
          apply(selected);
        }}
      >
        {props.options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </FormControl>
    );
  }

  return React.createElement(Select, {
    classNamePrefix: "react-select",
    isMulti: true,
    isSearchable: true,
    // The settings dialog scrolls; the menu has to escape it.
    menuPortalTarget: document.body,
    closeMenuOnSelect: props.limit === 1,
    placeholder: props.placeholder ?? "",
    options,
    value,
    components: { IndicatorSeparator: (): unknown => null },
    onChange: (next: unknown) => {
      const picked = (Array.isArray(next) ? next : []) as SelectOption[];
      apply(picked.map((option) => option.value));
    },
  });
}
