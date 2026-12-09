/**
 * The source switch for one entity page: the sources the entity is linked to,
 * in the settings' enabled order, with the box id each one knows it by.
 *
 * The picker appears for every source the entity is linked to, one of them
 * included: on a single-source entity it names the source the page reads,
 * which the cards below otherwise leave implicit.
 */
import { entitySources, type EntitySource } from "@/config/source-order";
import { boxNameForEndpoint } from "@/lib/box-name";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { SourceSwitch } from "@/ui/source/source-switch";
import { useSourceBoxes } from "@/ui/hooks/use-source-boxes";

export function EntitySourceSwitch(props: {
  stashIds:
    | ReadonlyArray<{ endpoint?: string | null; stash_id?: string | null }>
    | null
    | undefined;
  value: string;
  onPick(candidate: EntitySource): void;
}): unknown {
  const { settings, boxes } = useSourceBoxes();

  const candidates = entitySources(
    props.stashIds ?? [],
    boxes ?? [],
    settings,
    boxNameForEndpoint
  );

  return (
    <SourceSwitch
      id="sdl-entity-source"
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
