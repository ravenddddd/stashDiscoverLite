// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The source switch for one entity page: the sources the entity is linked to,
 * in the settings' enabled order, with the box id each one knows it by.
 *
 * The picker only appears when there is something to choose between; a
 * source-only entity (or one linked to a single source) gets nothing.
 */
import { getStashBoxes } from "@/config/boxes";
import {
  entitySources,
  type EntitySource,
  type SourceBox,
} from "@/config/source-order";
import { readPluginSettings } from "@/config/plugin-settings";
import { boxNameForEndpoint } from "@/lib/box-name";
import { React } from "@/ui/react";
import { SourceSwitch } from "@/ui/source-switch";

export function EntitySourceSwitch(props: {
  stashIds:
    | ReadonlyArray<{ endpoint?: string | null; stash_id?: string | null }>
    | null
    | undefined;
  value: string;
  onPick(candidate: EntitySource): void;
}): unknown {
  const [settings, setSettings] = React.useState<Record<
    string,
    unknown
  > | null>(null);
  const [boxes, setBoxes] = React.useState<SourceBox[]>([]);

  React.useEffect(() => {
    let live = true;
    readPluginSettings()
      .then((value) => {
        if (live) setSettings(value);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  React.useEffect(() => {
    let live = true;
    getStashBoxes()
      .then((found) => {
        if (live) setBoxes(found as SourceBox[]);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const candidates = entitySources(
    props.stashIds ?? [],
    boxes,
    settings,
    boxNameForEndpoint
  );

  return (
    <SourceSwitch
      id="sdr-entity-source"
      options={candidates}
      value={props.value}
      onPick={(endpoint) => {
        const candidate = candidates.find(
          (entry) => entry.endpoint === endpoint
        );
        if (candidate) props.onPick(candidate);
      }}
    />
  );
}
