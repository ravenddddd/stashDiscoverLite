// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The source an entity page (or the injected tab) reads from.
 *
 * Only the sources that carry the entity are offered; the current one names
 * the button, the menu lists the rest in the settings' order. The button stays
 * up whenever there is a source to name — one option is still an indicator of
 * what the list below is read from — and only an empty list renders nothing.
 */
import { t } from "@/lib/i18n";
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";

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
  if (props.options.length === 0) return null;
  const current =
    props.options.find((option) => option.endpoint === props.value) ??
    props.options[0];
  return (
    <Dropdown className="sdl-source-switch">
      <Tip label={t("dp.sourceSwitch.title")} placement="bottom">
        <DropdownToggle variant="secondary" id={props.id}>
          <span>{current?.name}</span>
        </DropdownToggle>
      </Tip>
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
