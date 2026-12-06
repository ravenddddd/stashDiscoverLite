/**
 * One tag's page.
 *
 * The header is Stash's tag detail header and the body is the shared entity
 * page (`entity-panel`), the same one the studio page uses. The header
 * resolves the tag against the library — a linked tag shows the local record
 * (description, aliases, parents, children, stash ids), a source-only one the
 * source's record (description, aliases).
 */
import { React } from "@/ui/react";
import { boxTagProfile } from "@/api/catalog";
import { lookupTags } from "@/data/tag-links";
import { boxIdFor, type StashIdLike } from "@/lib/stash-id";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import { pageActions } from "@/features/discover/context";
import { pageState as state } from "@/features/discover/state";
import { TagPage, type TagProfile } from "@/native/TagPage";
import { StatePanel } from "@/ui/scene-list/state";
import { EntityStateButtons } from "@/features/entity/state/entity-state-buttons";
import { useEntityState } from "@/features/entity/state/use-entity-state";
import { IgnoredNotice } from "@/features/entity/state/ignored-notice";
import { EntityActions } from "@/features/entity/links";
import { ImportEntityButton } from "@/features/entity/import/import-entity";
import {
  currentSource,
  EntitySceneTabs,
  entitySourceSwitch,
  stashIdsOn,
  subscriptionSince,
  useEntityProfile,
  useEntityWorks,
  usePanelFilters,
} from "./panel";

/** The local tag record, in the shape the page renders. */
function fromLocalTag(
  found: Record<string, unknown>,
  endpoint: string
): TagProfile {
  const rows = (value: unknown): Array<{ id?: string; name?: string }> =>
    Array.isArray(value)
      ? value
          .filter((row): row is Record<string, unknown> => !!row)
          .map((row) => ({
            id: String(row.id ?? ""),
            name: String(row.name ?? ""),
            boxId: boxIdFor(row.stash_ids as StashIdLike[], endpoint),
          }))
          .filter((row) => row.name)
      : [];
  const stashIds = Array.isArray(found.stash_ids) ? found.stash_ids : [];
  return {
    name: String(found.name ?? ""),
    image: String(found.image_path ?? ""),
    description: found.description ? String(found.description) : null,
    aliases: Array.isArray(found.aliases)
      ? found.aliases.map((alias) => String(alias))
      : [],
    parents: rows(found.parents),
    children: rows(found.children),
    stashIds: stashIds
      .filter(
        (id): id is Record<string, unknown> =>
          !!id && !!id.endpoint && !!id.stash_id
      )
      .map((id) => ({
        endpoint: String(id.endpoint),
        stash_id: String(id.stash_id),
        name: boxNameForEndpoint(String(id.endpoint)),
      })),
  };
}

/** The source's tag record, in the same shape. */
function fromBoxTag(profile: {
  name?: string;
  description?: string;
  aliases?: string[];
}): TagProfile {
  return {
    name: profile.name ?? "",
    description: profile.description ?? null,
    aliases: profile.aliases ?? [],
  };
}

export function TagFilterView(): unknown {
  const source = currentSource();
  const wantedId = state.tagId;
  const endpoint = String(state.tagEndpoint || source?.endpoint || "");

  const [importVersion, setImportVersion] = React.useState(0);
  const { profile, loading, sourceOnly, localId } =
    useEntityProfile<TagProfile>({
      endpoint,
      wantedId,
      loadLocal: async (target, id) => {
        const local = (await lookupTags(target, [id])).get(id);
        if (!local) return null;
        const data = await pageActions().callGQL<{
          findTag?: Record<string, unknown> | null;
        }>(
          "query($id:ID!){findTag(id:$id){id name description aliases" +
            " image_path parents{id name} children{id name}" +
            " stash_ids{endpoint stash_id}}}",
          { id: local.id }
        );
        const found = data?.findTag;
        return found
          ? { profile: fromLocalTag(found, target), localId: String(local.id) }
          : null;
      },
      loadBox: (target, id) =>
        boxTagProfile(target, id).then((box) => (box ? fromBoxTag(box) : null)),
      version: importVersion,
    });

  const entityState = useEntityState("tag", localId);
  const filters = usePanelFilters();
  const activeTab = state.tagTab === "recent" ? "recent" : "scenes";
  // The recent tab is the subscription window's read, not a slice of the
  // works list: same entity, same filters, one `since` apart.
  const since = subscriptionSince();
  // A local tag may be linked to more than one source tag (a merge in
  // Stash); its list is all of them, the same union the injected tab shows.
  const worksStashIds = stashIdsOn(profile?.stashIds, endpoint);
  const worksState = useEntityWorks({
    endpoint,
    entity: "tag",
    target: wantedId ?? "",
    stashIds: worksStashIds,
    includeUpcoming: filters.includeUpcoming,
    sceneState: filters.sceneState,
    includeOwned: filters.includeOwned,
    ready: filters.ready,
    active: activeTab === "scenes",
  });
  const recentState = useEntityWorks({
    endpoint,
    entity: "tag",
    target: wantedId ?? "",
    stashIds: worksStashIds,
    includeUpcoming: filters.includeUpcoming,
    sceneState: filters.sceneState,
    includeOwned: filters.includeOwned,
    ready: filters.ready,
    active: activeTab === "recent",
    since: since,
  });
  const pageTo = (
    which: "recent" | "scenes" | "costars",
    next: number
  ): Promise<void> => {
    pageActions().setPage?.(next);
    return (which === "recent" ? recentState : worksState).goTo(next);
  };

  if (!wantedId) {
    return <StatePanel kind="empty" message={t("dp.panel.openFromTag")} />;
  }

  return (
    <TagPage
      profile={profile ?? {}}
      loading={loading}
      endpoint={endpoint}
      sourceOnly={sourceOnly}
      titleExtra={
        localId ? (
          <EntityStateButtons
            state={entityState.state}
            onSet={entityState.set}
          />
        ) : null
      }
      detailsActions={
        localId ? (
          <EntityActions kind="tag" id={localId} />
        ) : sourceOnly && profile && wantedId ? (
          <ImportEntityButton
            kind="tag"
            endpoint={endpoint}
            stashId={wantedId}
            profile={profile as unknown as Record<string, unknown>}
            onImported={() => setImportVersion((v) => v + 1)}
          />
        ) : null
      }
    >
      {entityState.state === "ignored" ? (
        <IgnoredNotice onRestore={() => entityState.set(null)} />
      ) : (
        <EntitySceneTabs
          id="sdl-tag-tabs"
          activeTab={activeTab}
          onSelect={(key) => {
            if (key) pageActions().switchTagTab?.(key);
          }}
          recentLabel={t("dp.tag.recent")}
          recent={recentState.page}
          works={worksState.page}
          recentError={recentState.error}
          worksError={worksState.error}
          onPage={pageTo}
          includeUpcoming={filters.includeUpcoming}
          sceneState={filters.sceneState}
          sourceSwitch={entitySourceSwitch("tag", profile?.stashIds, endpoint)}
        />
      )}
    </TagPage>
  );
}
