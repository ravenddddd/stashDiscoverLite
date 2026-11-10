/**
 * One studio's page.
 *
 * The performer page's twin: the header is Stash's studio detail header, the
 * tabs are the subscription window ("recent") and everything the catalog holds
 * ("scenes"), and the list is the shared scene list. The header resolves the
 * studio against the library the way the scene modal does — a linked studio
 * shows the local record, a source-only one asks the source once.
 */
import { boxStudioProfile, catalogScenes } from "@/api/catalog";
import { readPluginSettings } from "@/config/plugin-settings";
import { effectiveIncludeUpcoming } from "@/config/released-preference";
import { effectiveSceneState, sceneStateQuery } from "@/config/scene-state";
import { lookupStudios } from "@/data/studio-links";
import { boxIdFor, type StashIdLike } from "@/lib/stash-id";
import { catalogSceneItem } from "../data/catalog";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { boxNameForEndpoint } from "@/lib/box-name";
import { pageActions } from "../context";
import { pageState as state } from "../state";
import { Badge, FormattedMessage, Tab, Tabs } from "@/native/stash";
import { StateBox } from "../ui/status";
import { StudioPage, type StudioProfile } from "@/native/StudioPage";
import { FilterScenes, type SceneItemLike } from "./entity-scenes";
import { EntitySourceSwitch } from "../ui/entity-source-switch";

/** The source the page's datasets were built from. */
function currentSource():
  | { endpoint: string; apiKey?: string; name?: string }
  | undefined {
  const latest = state.d.latest as
    | { source: { endpoint: string; apiKey?: string; name?: string } }
    | undefined;
  return latest?.source;
}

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

  // `undefined` while the fuller record is on its way; the header paints from
  // the card's name and logo until then.
  const [profile, setProfile] = React.useState<StudioProfile | undefined>(
    undefined
  );
  const [detailLoading, setDetailLoading] = React.useState(true);
  // True when the record came from the source: the name then carries the
  // cloud marker, as it does on the cards.
  const [sourceOnly, setSourceOnly] = React.useState(false);

  React.useEffect(() => {
    if (!endpoint || !wantedId) return;
    let live = true;
    // Another studio's record must not paint under this one's spinner: the
    // page keeps its component when the address names a new id.
    setProfile(undefined);
    setSourceOnly(false);
    setDetailLoading(true);
    const done = () => {
      if (live) setDetailLoading(false);
    };

    lookupStudios(endpoint, [wantedId])
      .then(async (byId) => {
        const local = byId.get(wantedId);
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
        return found ? fromLocalStudio(found, endpoint) : null;
      })
      .then((localProfile) => {
        if (!live || localProfile) return localProfile;
        // Not in the library: the source's own record, cached for a week.
        return boxStudioProfile(endpoint, wantedId).then((box) => {
          const next = box ? fromBoxStudio(box) : null;
          if (live && next) setSourceOnly(true);
          return next;
        });
      })
      .then((next) => {
        if (!live || !next) return;
        // The source pill belongs to the page: a source-only studio carries no
        // stash id of its own, so the address it was opened with is the link.
        if (!next.stashIds?.length) {
          next.stashIds = [
            {
              endpoint,
              stash_id: wantedId,
              name: boxNameForEndpoint(endpoint),
            },
          ];
        }
        setProfile(next);
      })
      .catch(() => undefined)
      .finally(done);

    return () => {
      live = false;
    };
  }, [endpoint, wantedId]);

  const [works, setWorks] = React.useState<SceneItemLike[] | null>(null);
  const [settings, setSettings] = React.useState<Record<
    string,
    unknown
  > | null>(null);
  const [settingsLoaded, setSettingsLoaded] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    readPluginSettings()
      .then((value) => {
        if (live) setSettings(value);
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setSettingsLoaded(true);
      });
    return () => {
      live = false;
    };
  }, []);

  // The released filter: the page's own choice, this tab's, then the setting.
  const includeUpcoming = effectiveIncludeUpcoming(
    state.includeUpcoming,
    settings
  );
  const sceneState = effectiveSceneState(state.sceneState, settings);

  React.useEffect(() => {
    if (!endpoint || !wantedId || !settingsLoaded) return;
    let live = true;
    setWorks(null);
    catalogScenes({
      endpoint,
      studio: wantedId,
      missingOnly: true,
      ...sceneStateQuery(sceneState),
      releasedOnly: !includeUpcoming,
      limit: 0,
    })
      .then((result) => {
        if (!live || !result) return;
        const box = {
          endpoint,
          name: boxNameForEndpoint(endpoint),
          apiKey: "",
        };
        setWorks(
          (result?.scenes ?? []).map(
            (row) => catalogSceneItem(box, row) as unknown as SceneItemLike
          )
        );
      })
      .catch(() => {
        if (live) setWorks([]);
      });
    return () => {
      live = false;
    };
  }, [endpoint, wantedId, includeUpcoming, state.sceneState, settingsLoaded]);

  // The page layer: the address carries it, the shell re-reads with it.
  const toggleReleased = (releasedOnly: boolean): void => {
    pageActions().setIncludeUpcoming?.(!releasedOnly);
  };

  if (!wantedId) {
    return <StateBox kind="empty" message={t("dp.panel.openFromStudio")} />;
  }

  const activeTab = state.studioTab === "recent" ? "recent" : "scenes";
  const since = (state.d.latest as { since?: string | null } | undefined)
    ?.since;
  const recent = recentWorks(works, since);
  const changeTab = (key: string | null): void => {
    if (!key) return;
    pageActions().switchStudioTab?.(key);
  };
  const tabTitle = (label: unknown, list: SceneItemLike[] | null): unknown => (
    <>
      {label}
      {list ? (
        <Badge
          className="left-spacing"
          pill
          variant="secondary"
          data-value={String(list.length)}
        >
          {new Intl.NumberFormat().format(list.length)}
        </Badge>
      ) : null}
    </>
  );

  // `StudioPage` swaps the logo for the cached file itself.
  const shown: StudioProfile = profile ?? {};

  const sourceSwitch = (
    <EntitySourceSwitch
      stashIds={profile?.stashIds ?? []}
      value={endpoint}
      onPick={(candidate) =>
        pageActions().openEntitySource?.(
          "studio",
          candidate.boxId,
          candidate.endpoint
        )
      }
    />
  );

  return (
    <StudioPage
      profile={shown}
      loading={detailLoading}
      endpoint={endpoint}
      sourceOnly={sourceOnly}
    >
      <Tabs
        id="sdr-studio-tabs"
        activeKey={activeTab}
        onSelect={changeTab}
        mountOnEnter
        unmountOnExit
      >
        <Tab eventKey="recent" title={tabTitle(t("dp.studio.recent"), recent)}>
          {recent ? (
            <FilterScenes
              items={recent}
              releasedOnly={!includeUpcoming}
              onReleasedOnly={toggleReleased}
              sceneState={sceneState}
              onSceneState={(next) => pageActions().setSceneState?.(next)}
              sourceSwitch={sourceSwitch}
            />
          ) : (
            <StateBox kind="loading" />
          )}
        </Tab>
        <Tab
          eventKey="scenes"
          title={tabTitle(<FormattedMessage id="scenes" />, works)}
        >
          {works ? (
            <FilterScenes
              items={works}
              releasedOnly={!includeUpcoming}
              onReleasedOnly={toggleReleased}
              sceneState={sceneState}
              onSceneState={(next) => pageActions().setSceneState?.(next)}
              sourceSwitch={sourceSwitch}
            />
          ) : (
            <StateBox kind="loading" />
          )}
        </Tab>
      </Tabs>
    </StudioPage>
  );
}

/**
 * The works released inside the subscription window, newest first is the
 * list's own sort. Same cutoff as the performer page, so the two agree.
 */
function recentWorks(
  works: SceneItemLike[] | null,
  since: string | null | undefined
): SceneItemLike[] | null {
  if (!works) return null;
  const cutoff = String(since ?? "").slice(0, 10);
  if (!cutoff) return works;
  return works.filter((item) => {
    const date = String(item.scene?.release_date ?? "").slice(0, 10);
    return !!date && date >= cutoff;
  });
}
