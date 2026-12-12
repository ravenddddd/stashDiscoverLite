/**
 * Links from this plugin into Stash's own UI.
 *
 * Two shapes of the same idea: the URL a settings count opens, and the "open in
 * Stash" action row on an entity page. A count answers "how many of this kind,
 * on this source, in this state"; the list it opens has to answer the same
 * question, or the reader is sent somewhere that disagrees with the number
 * they clicked. Two criteria do that: the state field (which lives on the
 * library record) and a stash id on that source (which is what "on this
 * source" means) — ANDed, so one performer linked on two boxes counts on each
 * and appears in each list.
 */
import { STATE_FIELD } from "@/data/state-field";
import { t } from "@/lib/i18n";
import { stashListUrl } from "@/lib/stash-list-url";
import { RouterLink } from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import type { EntityKind, EntityState } from "./state/api";
import { EntityStateButtons } from "./state/buttons";

/** The plural Stash's own URLs use for each kind. */
const LIST_PATH: Record<EntityKind, string> = {
  performer: "performers",
  studio: "studios",
  tag: "tags",
};

/** The native list for one kind, filtered to a state and, given one, a source. */
export function entityStateListUrl(
  kind: EntityKind,
  state: EntityState,
  endpoint?: string | null
): string {
  const criteria: unknown[] = [
    {
      type: "custom_fields",
      value: [{ field: STATE_FIELD, value: [state], modifier: "EQUALS" }],
    },
  ];
  if (endpoint) {
    criteria.push({
      type: "stash_id_endpoint",
      value: { endpoint, stashID: "" },
      modifier: "NOT_NULL",
    });
  }
  return stashListUrl(LIST_PATH[kind], criteria);
}

/** The action row under an entity page's details: open its real Stash page. */
export function EntityActions(props: {
  kind: EntityKind;
  id: string;
}): unknown {
  return (
    <Tip label={t("sdl.entities.link.openNative")}>
      <RouterLink
        to={`/${LIST_PATH[props.kind]}/${props.id}`}
        className="btn btn-primary"
      >
        {t("sdl.entities.link.openNative")}
      </RouterLink>
    </Tip>
  );
}

/**
 * The whole action row on a Discover entity page: the labelled subscribe and
 * ignore pair, then the link to Stash's own page. One home for the order, so
 * the three kinds cannot drift apart.
 */
export function EntityActionRow(props: {
  kind: EntityKind;
  id: string;
  state: EntityState | null;
  onSet(next: EntityState | null): void;
}): unknown {
  return (
    <>
      <EntityStateButtons
        state={props.state}
        onSet={props.onSet}
        variant="labelled"
      />
      <EntityActions kind={props.kind} id={props.id} />
    </>
  );
}
