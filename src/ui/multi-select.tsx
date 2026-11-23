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
 * An option may carry a cover and the muted lines Stash's group picker shows
 * under the name (the studio, the date). Those rows are drawn with react-select's
 * own `Option`, so hovering, focus and selection behave as they do natively.
 * The selected chips stay plain names, exactly like the native picker.
 *
 * A host without the library (a unit test, an older Stash) falls back to the
 * plain multiple `<select>` rather than rendering nothing.
 */
import {
  FormControl,
  reactSelect,
  reactSelectComponents,
} from "@/native/stash";
import { React } from "@/ui/react";

export interface MultiOption {
  id: string;
  name: string;
  /** A cover the Stash page can load itself; drawn ahead of the name. */
  image?: string;
  /** A muted line under the name, a group's studio. */
  studio?: string;
  /** A muted line under the name, a group's date. */
  date?: string;
}

interface SelectOption {
  value: string;
  label: string;
  image?: string;
  studio?: string;
  date?: string;
}

type OptionRenderer = (props: Record<string, unknown>) => unknown;

export function MultiSelect(props: {
  options: ReadonlyArray<MultiOption>;
  value: readonly string[];
  onChange(next: string[]): void;
  placeholder?: string;
  /** Why an option cannot be picked here; undefined means pickable. */
  disabledHint?(id: string): string | undefined;
  /** At most this many values; a new pick replaces the oldest. */
  limit?: number;
  /**
   * Where the menu renders. A dialog passes its own element so the menu
   * belongs to the dialog; with a target the menu is fixed-positioned, which
   * keeps it from scrolling — or being clipped by — the page behind it.
   */
  portalTarget?: HTMLElement | null;
}): unknown {
  const Select = reactSelect();
  const chosen = props.value;
  const byId = new Map(props.options.map((option) => [option.id, option]));
  // An option another record owns is not offered at all, the way a native
  // picker only lists what this record may pick.
  const options: SelectOption[] = props.options
    .filter((option) => !props.disabledHint?.(option.id))
    .map((option) => ({
      value: option.id,
      label: option.name,
      image: option.image,
      studio: option.studio,
      date: option.date,
    }));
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

  // A row with a cover (or a muted line) is drawn the way Stash's group
  // picker draws it: the shipped `Option` keeps the hover, focus and
  // selection, and only its content changes.
  const NativeOption = reactSelectComponents()?.Option as
    | OptionRenderer
    | undefined;
  const withDetails = options.some(
    (option) => option.image || option.studio || option.date
  );
  const Option: OptionRenderer | null =
    withDetails && NativeOption
      ? (optionProps) => {
          const option = (optionProps.data ?? {}) as SelectOption;
          return React.createElement(NativeOption, {
            ...optionProps,
            children: (
              <span className="sdl-msv-option">
                <span className="sdl-msv-row">
                  {option.image ? (
                    <img
                      className="sdl-msv-image"
                      src={option.image}
                      loading="lazy"
                      alt=""
                    />
                  ) : null}
                  <span className="sdl-msv-details">
                    <span className="sdl-msv-title">{option.label}</span>
                    {option.studio ? (
                      <span className="sdl-msv-sub">{option.studio}</span>
                    ) : null}
                    {option.date ? (
                      <span className="sdl-msv-sub">{option.date}</span>
                    ) : null}
                  </span>
                </span>
              </span>
            ),
          });
        }
      : null;

  return React.createElement(Select, {
    classNamePrefix: "react-select",
    isMulti: true,
    isSearchable: true,
    // The dialog scrolls; the menu has to escape it. Without a target it
    // goes to the body and keeps react-select's absolute positioning; inside
    // a dialog it is fixed-positioned, which also stops react-select from
    // scrolling the page to make room for it.
    menuPortalTarget: props.portalTarget ?? document.body,
    menuPosition: props.portalTarget ? "fixed" : "absolute",
    closeMenuOnSelect: props.limit === 1,
    placeholder: props.placeholder ?? "",
    options,
    value,
    components: {
      IndicatorSeparator: (): unknown => null,
      ...(Option ? { Option } : {}),
    },
    onChange: (next: unknown) => {
      const picked = (Array.isArray(next) ? next : []) as SelectOption[];
      apply(picked.map((option) => option.value));
    },
  });
}
