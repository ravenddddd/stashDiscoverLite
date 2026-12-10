/**
 * One studio's page.
 *
 * The header is Stash's studio detail header and the body is the shared
 * entity page (`entity-panel`): the subscription window's works and the whole
 * catalog's, over the same scene list. The header resolves the studio against
 * the library the way the scene dialog does — a linked studio shows the local
 * record, a source-only one asks the source once.
 */
import { React } from "@/ui/react";
import { SourceCloud } from "@/ui/source/source-cloud";
import { boxStudioProfile } from "@/api/box-profiles";
import { lookupStudios } from "@/data/studio-links";
import { boxIdFor, type StashIdLike } from "@/lib/stash-id";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import { noBoxText } from "@/lib/failure-text";
import { pageActions } from "@/features/core/context";
import { pageState } from "@/features/core/state";
import { type StudioProfile } from "@/native/components/Studios/StudioDetailsPanel";
import { StudioPage } from "@/native/components/Studios/StudioPage";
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

/** The local studio record, in the shape the page renders. */
function fromLocalStudio(
  found: Record<string, unknown>,
  endpoint: string
): StudioProfile {
  const parent = found.parent_studio as
    | { id?: unknown; name?: unknown; stash_ids?: StashIdLike[] }
    | null
    | undefined;
  const tags = Array.isArray(found.tags) ? found.tags : [];
  const stashIds = Array.isArray(found.stash_ids) ? found.stash_ids : [];
  return {
    name: String(found.name ?? ""),
    image: String(found.image_path ?? ""),
    aliases: Array.isArray(found.aliases)
      ? found.aliases.map((alias) => String(alias))
      : [],
    details: found.details ? String(found.details) : null,
    urls: Array.isArray(found.urls) ? found.urls.map((url) => String(url)) : [],
    parent:
      parent?.id || parent?.name
        ? {
            id: String(parent?.id ?? ""),
            name: String(parent?.name ?? ""),
            boxId: boxIdFor(parent?.stash_ids, endpoint),
          }
        : null,
    tags: tags
      .filter((tag): tag is Record<string, unknown> => !!tag)
      .map((tag) => ({
        id: String(tag.id ?? ""),
        name: String(tag.name ?? ""),
        boxId: boxIdFor(tag.stash_ids as StashIdLike[], endpoint),
      }))
      .filter((tag) => tag.name),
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

/** The source's studio record, in the same shape. */
function fromBoxStudio(profile: {
  name?: string;
  image?: string;
  aliases?: string[];
  urls?: string[];
  parent?: { id?: string; name?: string } | null;
}): StudioProfile {
  return {
    name: profile.name ?? "",
    image: profile.image ?? "",
    aliases: profile.aliases ?? [],
    urls: profile.urls ?? [],
    parent: profile.parent?.id
      ? {
          // A source record's parent is a box studio: the same id the plugin
          // page is keyed by.
          id: String(profile.parent.id),
          name: String(profile.parent.name ?? ""),
          boxId: String(profile.parent.id),
        }
      : null,
  };
}

export function StudioFilterView(): unknown {
  const wantedId = pageState.studioId;
  const { endpoint, ready: sourceReady } = useEntityEndpoint(
    pageState.studioEndpoint
  );

  const [importVersion, setImportVersion] = React.useState(0);
  const { profile, loading, sourceOnly, localId, missing } =
    useEntityProfile<StudioProfile>({
      endpoint,
      wantedId,
      loadLocal: async (target, id) => {
        const local = (await lookupStudios(target, [id])).get(id);
        if (!local) return null;
        const data = await pageActions().callGQL<{
          findStudio?: Record<string, unknown> | null;
        }>(
          "query($id:ID!){findStudio(id:$id){id name aliases image_path urls" +
            " details parent_studio{id name} tags{id name}" +
            " stash_ids{endpoint stash_id}}}",
          { id: local.id }
        );
        const found = data?.findStudio;
        return found
          ? {
              profile: fromLocalStudio(found, target),
              localId: String(local.id),
            }
          : null;
      },
      loadBox: (target, id) =>
        boxStudioProfile(target, id).then((box) =>
          box ? fromBoxStudio(box) : null
        ),
      version: importVersion,
    });

  const entityState = useEntityState("studio", localId);
  const filters = usePanelFilters();
  const activeTab =
    pageState.studioTab === "recent"
      ? "recent"
      : pageState.studioTab === "discover"
        ? "discover"
        : "scenes";
  // The recent tab is the subscription window's read, not a slice of the
  // works list: same entity, same filters, one `since` apart.
  const since = subscriptionSince();
  // A local studio may carry several source links (a merge in Stash); its
  // list is their union, as on the injected tab.
  const worksStashIds = stashIdsOn(profile?.stashIds, endpoint);
  const worksState = useEntityWorks({
    endpoint,
    entity: "studio",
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
    entity: "studio",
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
    entity: "studio",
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
    entityType: "studio" as const,
    stashIds: worksStashIds,
  };
  // Neither the library nor the source has this studio: nothing to open.
  React.useEffect(() => {
    if (missing) pageActions().entityNotFound?.("studio");
  }, [missing]);
  // An address with no id names no studio; the page sends it to the root
  // before this view renders.
  if (!wantedId) return null;
  // The source comes from the address or the settings; wait for it instead
  // of looking the studio up on an empty endpoint.
  if (!sourceReady) return <StatePanel kind="loading" />;
  if (!endpoint) {
    return <StatePanel kind="error" message={noBoxText()} />;
  }

  return (
    <StudioPage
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
          <EntityActions kind="studio" id={localId} />
        ) : sourceOnly && profile && wantedId ? (
          <ImportEntityButton
            kind="studio"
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
          id="sdl-studio-tabs"
          activeTab={activeTab}
          onSelect={(key) => {
            if (key) pageActions().switchStudioTab?.(key);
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
          sourceSwitch={entitySourceSwitch(
            "studio",
            profile?.stashIds,
            endpoint
          )}
        />
      )}
    </StudioPage>
  );
}
