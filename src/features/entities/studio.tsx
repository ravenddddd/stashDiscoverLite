/**
 * One studio's page.
 *
 * The header is Stash's studio detail header and the body is the shared
 * entity page (`entity-panel`): the subscription window's works and the whole
 * catalog's, over the same scene list. The header resolves the studio against
 * the library the way the scene modal does — a linked studio shows the local
 * record, a source-only one asks the source once.
 */
import { React } from "@/ui/react";
import { boxStudioProfile } from "@/api/catalog";
import { lookupStudios } from "@/data/studio-links";
import { boxIdFor, type StashIdLike } from "@/lib/stash-id";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import { pageActions } from "@/features/discover/context";
import { pageState as state } from "@/features/discover/state";
import { StudioPage, type StudioProfile } from "@/native/StudioPage";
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
  const source = currentSource();
  const wantedId = state.studioId;
  const endpoint = String(state.studioEndpoint || source?.endpoint || "");

  const [importVersion, setImportVersion] = React.useState(0);
  const { profile, loading, sourceOnly, localId } =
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
  const activeTab = state.studioTab === "recent" ? "recent" : "scenes";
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
  const pageTo = (
    which: "recent" | "scenes" | "costars",
    next: number
  ): Promise<void> => {
    pageActions().setPage?.(next);
    return (which === "recent" ? recentState : worksState).goTo(next);
  };

  if (!wantedId) {
    return <StatePanel kind="empty" message={t("dp.panel.openFromStudio")} />;
  }

  return (
    <StudioPage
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
          <EntityActions kind="studio" id={localId} />
        ) : sourceOnly && profile && wantedId ? (
          <ImportEntityButton
            kind="studio"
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
          id="sdl-studio-tabs"
          activeTab={activeTab}
          onSelect={(key) => {
            if (key) pageActions().switchStudioTab?.(key);
          }}
          recentLabel={t("dp.studio.recent")}
          recent={recentState.page}
          works={worksState.page}
          recentError={recentState.error}
          worksError={worksState.error}
          onPage={pageTo}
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
