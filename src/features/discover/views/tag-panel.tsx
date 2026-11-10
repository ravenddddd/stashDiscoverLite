/**
 * One tag's page.
 *
 * The studio page's twin: Stash's tag header, the recent/scenes tabs and the
 * shared scene list. The header resolves the tag against the library — a linked
 * tag shows the local record (description, aliases, parents, children, stash
 * ids), a source-only one the source's record (description, aliases).
 */
import { boxTagProfile, catalogScenes } from "@/api/catalog";
import { readPluginSettings } from "@/config/plugin-settings";
import { effectiveIncludeUpcoming } from "@/config/released-preference";
import { effectiveSceneState, sceneStateQuery } from "@/config/scene-state";
import { lookupTags } from "@/data/tag-links";
import { boxIdFor, type StashIdLike } from "@/lib/stash-id";
import { catalogSceneItem } from "../data/catalog";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { boxNameForEndpoint } from "@/lib/box-name";
import { pageActions } from "../context";
import { pageState as state } from "../state";
import { Badge, FormattedMessage, Tab, Tabs } from "@/native/stash";
import { StateBox } from "../ui/status";
import { TagPage, type TagProfile } from "@/native/TagPage";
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

  // `undefined` while the record is on its way; the panel spins until it lands.
  const [profile, setProfile] = React.useState<TagProfile | undefined>(
    undefined
  );
  const [detailLoading, setDetailLoading] = React.useState(true);
  // True when the record came from the source: the name carries the cloud.
  const [sourceOnly, setSourceOnly] = React.useState(false);

  React.useEffect(() => {
    if (!endpoint || !wantedId) return;
    let live = true;
    setProfile(undefined);
    setSourceOnly(false);
    setDetailLoading(true);
    const done = () => {
      if (live) setDetailLoading(false);
    };

    lookupTags(endpoint, [wantedId])
      .then(async (byId) => {
        const local = byId.get(wantedId);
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
        return found ? fromLocalTag(found, endpoint) : null;
      })
      .then((localProfile) => {
        if (!live || localProfile) return localProfile;
        // Not in the library: the source's own record, cached for a week.
        return boxTagProfile(endpoint, wantedId).then((box) => {
          const next = box ? fromBoxTag(box) : null;
          if (live && next) setSourceOnly(true);
          return next;
        });
      })
      .then((next) => {
        if (!live || !next) return;
        // The source pill belongs to the page: a source-only tag carries no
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
      tag: wantedId,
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
    return <StateBox kind="empty" message={t("dp.panel.openFromTag")} />;
  }

  const activeTab = state.tagTab === "recent" ? "recent" : "scenes";
  const since = (state.d.latest as { since?: string | null } | undefined)
    ?.since;
  const recent = recentWorks(works, since);
  const changeTab = (key: string | null): void => {
    if (!key) return;
    pageActions().switchTagTab?.(key);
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

  const sourceSwitch = (
    <EntitySourceSwitch
      stashIds={profile?.stashIds ?? []}
      value={endpoint}
      onPick={(candidate) =>
        pageActions().openEntitySource?.(
          "tag",
          candidate.boxId,
          candidate.endpoint
        )
      }
    />
  );

  return (
    <TagPage
      profile={profile ?? {}}
      loading={detailLoading}
      endpoint={endpoint}
      sourceOnly={sourceOnly}
    >
      <Tabs
        id="sdr-tag-tabs"
        activeKey={activeTab}
        onSelect={changeTab}
        mountOnEnter
        unmountOnExit
      >
        <Tab eventKey="recent" title={tabTitle(t("dp.tag.recent"), recent)}>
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
    </TagPage>
  );
}

/**
 * The works released inside the subscription window, newest first is the
 * list's own sort. Same cutoff as the other entity pages.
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
