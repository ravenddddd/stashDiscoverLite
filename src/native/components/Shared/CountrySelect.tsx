/**
 * Copied from Stash, ui/v2.5/src/components/Shared/CountrySelect.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the option list comes from `lib/country-options` instead of
 * `i18n-iso-countries`; in a browser that supports `Intl.DisplayNames` it is
 * the same `{label, value}` list. The control is the host's base react-select
 * (`PluginApi.libraries.ReactSelect`); upstream uses its `creatable` flavour,
 * so free-text entry is not offered. A host without react-select keeps a
 * plain field. The control is not rendered anywhere in the plugin today.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { FormControl, React, reactSelect } from "../../stash";
import { CountryLabel } from "./CountryLabel";
import { getCountries } from "@/lib/country-options";

export function CountrySelect(props: {
  value?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  className?: string;
  showFlag?: boolean;
  isClearable?: boolean;
  menuPortalTarget?: HTMLElement | null;
}): unknown {
  const Select = reactSelect();
  if (!Select) {
    return (
      <FormControl
        className="text-input"
        value={props.value ?? ""}
        onChange={(event: { currentTarget: { value: string } }) =>
          props.onChange?.(event.currentTarget.value)
        }
      />
    );
  }

  const options = getCountries();
  const selected = props.value
    ? (options.find((option) => option.value === props.value) ?? {
        label: props.value,
        value: props.value,
      })
    : null;

  return (
    <Select
      className={`CountrySelect ${props.className ?? ""}`.trim()}
      classNamePrefix="react-select"
      value={selected}
      isClearable={props.isClearable !== false}
      formatOptionLabel={(option: { value: string }) => (
        <CountryLabel country={option.value} showFlag={props.showFlag} />
      )}
      placeholder="Country"
      options={options}
      onChange={(option: { value?: string } | null) =>
        props.onChange?.(option?.value ?? "")
      }
      isDisabled={props.disabled || !props.onChange}
      components={{ IndicatorSeparator: null }}
      menuPortalTarget={props.menuPortalTarget ?? null}
    />
  );
}
