import { t, tn } from "@/lib/i18n";
import { React } from "@/ui/react";
import { faTags, faUser, faVideo, Icon } from "@/native/stash";
import { entityStates, type EntityStateRow } from "@/api/entities";
import type { EntityKind } from "@/features/entity/entity-state-api";
import { boxNameForEndpoint } from "@/lib/box-name";
import { entityStateListUrl } from "@/features/entity/native-list-link";
import { discoverBridge } from "@/stores/discover-bridge";
import type { BoxLike } from "@/config/boxes";
import { Setting } from "../fields/setting-section";

/** `SelectSetting` from Stash: a `Form.Control` rendered as a select. */
export function IgnoredCount(props: {
  kind: EntityKind;
  endpoint: string;
  icon: unknown;
  value: number;
  label: string;
}): unknown {
  if (!props.value) {
    return (
      <span className="sdl-source-count" title={props.label}>
        <Icon icon={props.icon} />
        <span>{props.value}</span>
      </span>
    );
  }
  return (
    <a
      className="sdl-source-count"
      href={entityStateListUrl(props.kind, "ignored", props.endpoint)}
      title={props.label}
      aria-label={props.label}
    >
      <Icon icon={props.icon} />
      <span>{props.value}</span>
    </a>
  );
}

/**
 * What is ignored, counted per source, as the last block of the plugin card.
 *
 * It has no controls: each count links into Stash's own ignored list for that
 * source, which is where the entity is dealt with.
 */
export function IgnoredEntities(): unknown {
  const [rows, setRows] = React.useState<EntityStateRow[] | null>(null);

  React.useEffect(() => {
    let live = true;
    entityStates()
      .then((found) => {
        if (live) setRows(found);
      })
      .catch(() => {
        if (live) setRows([]);
      });
    return () => {
      live = false;
    };
  }, []);

  const bySource = new Map<string, Record<EntityKind, number>>();
  // Every configured source gets a row, zero or not: the section is a view of
  // the sources, and a source that only disappears when it has nothing to say
  // makes the reader wonder whether it was counted at all.
  for (const box of (discoverBridge().boxes?.() ?? []) as BoxLike[]) {
    bySource.set(box.endpoint, { performer: 0, studio: 0, tag: 0 });
  }
  for (const row of rows ?? []) {
    if (row.state !== "ignored") continue;
    const counts = bySource.get(row.endpoint) ?? {
      performer: 0,
      studio: 0,
      tag: 0,
    };
    counts[row.kind] += 1;
    bySource.set(row.endpoint, counts);
  }
  const sources = [...bySource.entries()].sort(([left], [right]) =>
    left.localeCompare(right)
  );

  return (
    <>
      <Setting heading={t("dp.settings.ignored.heading")} />
      {rows === null ? null : sources.length === 0 ? (
        <p className="text-muted sdl-source-empty">
          {t("dp.settings.ignored.empty")}
        </p>
      ) : (
        <div className="sdl-source-list">
          {sources.map(([endpoint, counts]) => (
            <div className="sdl-source-row" key={endpoint}>
              <span className="sdl-source-who">
                <span className="sdl-source-name">
                  {boxNameForEndpoint(endpoint)}
                </span>
                <span className="sdl-source-endpoint">{endpoint}</span>
              </span>
              <span className="sdl-source-counts">
                <IgnoredCount
                  kind="performer"
                  endpoint={endpoint}
                  icon={faUser}
                  value={counts.performer}
                  label={tn("performer")}
                />
                <IgnoredCount
                  kind="studio"
                  endpoint={endpoint}
                  icon={faVideo}
                  value={counts.studio}
                  label={tn("studio")}
                />
                <IgnoredCount
                  kind="tag"
                  endpoint={endpoint}
                  icon={faTags}
                  value={counts.tag}
                  label={tn("tag")}
                />
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
