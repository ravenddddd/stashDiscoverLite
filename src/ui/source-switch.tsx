// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The source an entity page (or the injected tab) reads from.
 *
 * Only the sources that carry the entity are offered; the current one names
 * the button, the menu lists the rest in the settings' order. When there is
 * nothing to choose between, the control renders nothing.
 */
import { t } from "@/lib/i18n";
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
} from "@/native/stash";
import { React } from "@/ui/react";

export interface SourceOption {
  endpoint: string;
  name: string;
}

export function SourceSwitch(props: {
  id: string;
  options: ReadonlyArray<SourceOption>;
  value: string;
  onPick(endpoint: string): void;
}): unknown {
  if (props.options.length <= 1) return null;
  const current =
    props.options.find((option) => option.endpoint === props.value) ??
    props.options[0];
  return (
    <Dropdown className="sdr-source-switch">
      <DropdownToggle
        variant="secondary"
        id={props.id}
        title={t("dp.sourceSwitch.title")}
      >
        <span>{current?.name}</span>
      </DropdownToggle>
      <DropdownMenu>
        {props.options.map((option) => (
          <DropdownItem
            key={option.endpoint}
            active={option.endpoint === current?.endpoint}
            onClick={() => props.onPick(option.endpoint)}
          >
            {option.name}
          </DropdownItem>
        ))}
      </DropdownMenu>
    </Dropdown>
  );
}
