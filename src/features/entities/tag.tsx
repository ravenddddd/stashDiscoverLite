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
import { SourceCloud } from "@/ui/source/source-cloud";
import { boxTagProfile } from "@/api/box-profiles";
import { lookupTags } from "@/data/tag-links";
import { boxIdFor, type StashIdLike } from "@/lib/stash-id";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import { noBoxText } from "@/lib/failure-text";
import { pageActions } from "@/features/core/context";
import { pageState } from "@/features/core/state";
import { type TagProfile } from "@/native/components/Tags/TagDetailsPanel";
import { TagPage } from "@/native/components/Tags/TagPage";
import { StatePanel } from "@/ui/scene-list/state-panel";
import { EntityStateButtons } from "@/features/entity/state/buttons";
import { useEntityState } from "@/features/entity/state/hooks";
import { IgnoredNotice } from "@/features/entity/state/notice";
import { EntityActions } from "@/features/entity/links";
import { ImportEntityButton } from "./import-entity";
import {
  DiscoverExtra,
  DiscoverStatus,
  EntityWorksTabs,
  entitySourceSwitch,
  stashIdsOn,
  subscriptionSince,
  useEntityEndpoint,
  useEntityProfile,
  useEntityDiscover,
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
  const wantedId = pageState.tagId;
  const { endpoint, ready: sourceReady } = useEntityEndpoint(
    pageState.tagEndpoint
  );

  const [importVersion, setImportVersion] = React.useState(0);
  const { profile, loading, sourceOnly, localId, missing } =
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
  const activeTab =
    pageState.tagTab === "recent"
      ? "recent"
      : pageState.tagTab === "discover"
        ? "discover"
        : "scenes";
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
  // The discover tab: the same lists walked on the source, the way the
  // injected tab reads them.
  const discoverState = useEntityDiscover({
    endpoint,
    entity: "tag",
    target: wantedId ?? "",
    stashIds: worksStashIds,
    includeUpcoming: filters.includeUpcoming,
    sceneState: filters.sceneState,
    includeOwned: filters.includeOwned,
    ready: filters.ready,
    active: activeTab === "discover",
  });
  const discoverTarget = {
    endpoint,
    entityType: "tag" as const,
    stashIds: worksStashIds,
  };
  // Neither the library nor the source has this tag: nothing to open.
  React.useEffect(() => {
    if (missing) pageActions().entityNotFound?.("tag");
  }, [missing]);
  // An address with no id names no tag; the page sends it to the root before
  // this view renders.
  if (!wantedId) return null;
  // The source comes from the address or the settings; wait for it instead
  // of looking the tag up on an empty endpoint.
  if (!sourceReady) return <StatePanel kind="loading" />;
  if (!endpoint) {
    return <StatePanel kind="error" message={noBoxText()} />;
  }

  return (
    <TagPage
      profile={profile ?? {}}
      loading={loading}
      endpoint={endpoint}
      sourceOnly={sourceOnly}
      sourceMarker={<SourceCloud />}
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
            name={profile?.name}
            onImported={() => setImportVersion((v) => v + 1)}
          />
        ) : null
      }
    >
      {entityState.state === "ignored" ? (
        <IgnoredNotice onRestore={() => entityState.set(null)} />
      ) : (
        <EntityWorksTabs
          id="sdl-tag-tabs"
          activeTab={activeTab}
          onSelect={(key) => {
            if (key) pageActions().switchTagTab?.(key);
          }}
          recentLabel={t("sdl.entities.tab.recent")}
          works={worksState}
          recent={recentState}
          discover={discoverState}
          discoverExtra={
            <DiscoverExtra target={discoverTarget} read={discoverState} />
          }
          discoverStatus={<DiscoverStatus read={discoverState} />}
          includeUpcoming={filters.includeUpcoming}
          sceneState={filters.sceneState}
          sourceSwitch={entitySourceSwitch("tag", profile?.stashIds, endpoint)}
        />
      )}
    </TagPage>
  );
}
