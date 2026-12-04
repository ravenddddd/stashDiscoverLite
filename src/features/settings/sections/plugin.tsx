/**
 * The plugin card: the sources the page reads, what new readers start with,
 * and the counts of what is ignored.
 *
 * Stash's settings layout is a `setting-section` (an `h1` and a `Card`) with
 * `setting` rows: a heading and an optional sub-heading on the left, the
 * control on the right. The layout classes come from Stash's own settings
 * route, which ships them with the stylesheets this page copies.
 */
import { settingBool } from "@/config/settings-registry";
import {
  cacheOnlyForced,
  defaultPerformerFilter,
  defaultSceneState,
} from "@/config/list-preferences";
import { nextSceneState } from "@/config/scene-state";
import { STATE_LOOK } from "@/ui/state-filter-button";
import {
  genderLabel,
  PerformerGenderButton,
  PerformerLibraryButton,
  PerformerTransButton,
} from "@/ui/performer-filter-buttons";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import {
  Button,
  faBox,
  faCalendarCheck,
  faHardDrive,
  faRotate,
  FormattedMessage,
  Icon,
  RouterLink,
} from "@/native/stash";
import { SourceOrderList } from "../sources/source-order-list";
import {
  ImportFavoritesSection,
  type ImportFavoritesResult,
} from "@/features/entity/import-favorites";
import { entityStates } from "@/api/entities";
import {
  type AfterDecision,
  parseAfterDecision,
  setAfterDecision,
} from "@/config/modal-behavior";
import { readSubscriptionCounts, type SourceCounts } from "@/api/subscriptions";
import {
  getSourceRows,
  refreshSource,
  type SourceRow,
} from "@/data/source-rows";
import { setBoxNames } from "@/lib/box-name";
import { discoverBridge } from "@/stores/discover-bridge";
import type { BoxLike } from "@/data/source-rows";
import { Setting, SettingSection } from "../fields/setting-section";
import { Select } from "./controls";
import { useSettingsForm } from "./form";
import { reloadDatasets } from "./shared";
import { OverviewLayoutSetting } from "../overview/layout-dialog";
import { CardRibbonSetting } from "../cards/ribbon-dialog";

export function PluginSettingsSection(): unknown {
  const { settings, loaded, save, note } = useSettingsForm();
  // The after-decision select is optimistic: the write is a round trip, and
  // the control must not snap back to the old value while it lands.
  const [after, setAfter] = React.useState<AfterDecision | null>(null);
  // The source list is drawn from Stash's configured boxes. The cached read
  // paints it at once; the probe then refreshes stale verdicts in the
  // background, so a slow source delays the badges, never the list.
  const [boxesReady, setBoxesReady] = React.useState(false);
  const [sourceRows, setSourceRows] = React.useState<SourceRow[] | null>(null);
  const [refreshing, setRefreshing] = React.useState<Set<string>>(new Set());
  const [refreshingAll, setRefreshingAll] = React.useState(false);

  const applyRows = React.useCallback((rows: SourceRow[]): void => {
    setSourceRows(rows);
    const usable = rows
      .filter((row) => row.status === "ok")
      .map((row) => ({ endpoint: row.endpoint, name: row.name }));
    setBoxNames(usable);
    discoverBridge().setBoxes?.(usable as BoxLike[]);
  }, []);

  React.useEffect(() => {
    let live = true;
    getSourceRows()
      .then((rows) => {
        if (!live) return;
        applyRows(rows);
        setBoxesReady(true);
      })
      .catch(() => {
        if (live) setBoxesReady(true);
      })
      .finally(() => {
        // The cached read has painted; a slow probe only updates badges.
        getSourceRows({ probe: true, force: true })
          .then((rows) => {
            if (live) applyRows(rows);
          })
          .catch(() => undefined);
      });
    return () => {
      live = false;
    };
  }, [applyRows]);

  const recheck = async (endpoint?: string): Promise<void> => {
    if (refreshingAll || refreshing.size > 0) return;
    if (endpoint) {
      setRefreshing((current) => new Set(current).add(endpoint));
    } else {
      setRefreshingAll(true);
    }
    try {
      applyRows(await refreshSource(endpoint));
    } catch (error) {
      discoverBridge().toast?.(String((error as Error)?.message ?? error), {
        variant: "danger",
      });
    } finally {
      if (endpoint) {
        setRefreshing((current) => {
          const next = new Set(current);
          next.delete(endpoint);
          return next;
        });
      } else {
        setRefreshingAll(false);
      }
    }
  };

  const busyEndpoints = refreshingAll
    ? new Set((sourceRows ?? []).map((row) => row.endpoint))
    : refreshing;

  // What is subscribed on each source, counted by the backend from Stash's
  // own custom field. A missing answer (no Python, an older backend) simply
  // leaves the counts off the rows.
  const [sourceCounts, setSourceCounts] = React.useState<Record<
    string,
    SourceCounts
  > | null>(null);
  React.useEffect(() => {
    let live = true;
    readSubscriptionCounts()
      .then((value) => {
        if (live) setSourceCounts(value);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // The ignored half of the same count pairs. The mirror behind this op is
  // refreshed from Stash's database before it answers, so an entity ignored in
  // Stash's own UI is counted on the next visit.
  const [ignoredCounts, setIgnoredCounts] = React.useState<Record<
    string,
    SourceCounts
  > | null>(null);
  React.useEffect(() => {
    let live = true;
    const field = {
      performer: "performers",
      studio: "studios",
      tag: "tags",
    } as const;
    entityStates()
      .then((rows) => {
        if (!live) return;
        const out: Record<string, SourceCounts> = {};
        for (const row of rows) {
          if (row.state !== "ignored") continue;
          const endpoint = row.endpoint.trim().toLowerCase();
          if (!endpoint) continue;
          const counts = out[endpoint] ?? {
            endpoint,
            performers: 0,
            studios: 0,
            tags: 0,
          };
          counts[field[row.kind]] += 1;
          out[endpoint] = counts;
        }
        setIgnoredCounts(out);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // The unreleased default: the word before its toggle names the current
  // state, and the toggle's pressed look repeats the toolbar's filter — on
  // means released only, so the two buttons read the same way.
  const includeUpcoming = settingBool(settings, "includeUpcoming");
  const releasedOnly = !includeUpcoming;
  const upcomingLabel = t(
    includeUpcoming ? "released.shown" : "released.hidden"
  );
  const sceneDefault = defaultSceneState(settings);
  const perfFilter = defaultPerformerFilter(settings);
  const cacheDefault = settingBool(settings, "cachedOnly");
  const ownedDefault = settingBool(settings, "showOwned");
  const ownedLabel = t(ownedDefault ? "dp.owned.shown" : "dp.owned.hidden");
  // A wanted or ignored default makes every list read the decisions, so the
  // switch is on and disabled. The label names what the list reads either way;
  // the disabled state is what says it was not the reader's pick.
  const cacheForced = cacheOnlyForced(sceneDefault);
  const cacheOn = cacheForced || cacheDefault;
  const cacheLabel = t(cacheOn ? "dp.cache.on" : "dp.cache.off");
  const currentAfter = after ?? parseAfterDecision(settings.modalAfter);

  return (
    <>
      <SettingSection heading={t("dp.settings.plugin")}>
        {/* The sources are a list, not one row's control: the order and the
          switches together decide what every read uses. The add button opens
          Stash's own metadata-providers tab; the stash-box section carries
          `id="stash-boxes"`, which the browser's fragment scrolling honours. */}
        <div className="setting sdl-setting-block">
          <div>
            <h3>{t("dp.settings.source")}</h3>
            <div className="sub-heading">{t("dp.settings.sourceHint")}</div>
          </div>
          <div className="sdl-source-actions">
            <Button
              variant="secondary"
              className="sdl-source-refresh"
              disabled={refreshingAll || refreshing.size > 0}
              onClick={() => {
                void recheck();
              }}
            >
              <Icon
                icon={faRotate}
                className={refreshingAll ? "spinning" : undefined}
              />
              {t("dp.settings.sourceRefresh")}
            </Button>
            {/* A router link drawn as a button (Stash's LinkContainer shape):
              the click stays in this tab and in the SPA. */}
            <RouterLink
              to="/settings?tab=metadata-providers#stash-boxes"
              className="btn btn-primary"
            >
              <FormattedMessage id="actions.add" />
            </RouterLink>
          </div>
        </div>
        {boxesReady ? (
          <SourceOrderList
            boxes={
              sourceRows ?? ((discoverBridge().boxes?.() ?? []) as BoxLike[])
            }
            value={settings.sources}
            counts={sourceCounts}
            ignored={ignoredCounts}
            busy={busyEndpoints}
            onRefreshSource={(endpoint) => {
              void recheck(endpoint);
            }}
            onChange={(next) => {
              save("sources", JSON.stringify(next));
              reloadDatasets();
            }}
          />
        ) : null}

        {/* The favourites importer writes subscriptions, so it is a row under
          the source list it feeds, not a section of its own. */}
        <ImportFavoritesSection
          onDone={(result: ImportFavoritesResult) => {
            discoverBridge().toast?.(
              result.skipped
                ? t("dp.favorites.doneSkipped", {
                    n: result.subscribed,
                    skipped: result.skipped,
                  })
                : t("dp.favorites.done", { n: result.subscribed })
            );
            reloadDatasets();
          }}
        />

        {note ? <Setting heading="">{note}</Setting> : null}
      </SettingSection>
      {/* How the plugin reads: the lists' opening filters, what a mark does,
          and the two layouts the pages draw from. */}
      <SettingSection heading={t("dp.settings.browsing")}>
        <Setting heading={t("dp.settings.sceneDefaults")}>
          {/* One row of scene defaults: the unreleased toggle, the read source
            and the scene filter's default state. */}
          {loaded ? (
            <span className="sdl-dp-setting-controls sdl-dp-setting-grid">
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state">{upcomingLabel}</span>
                <Button
                  variant={releasedOnly ? "primary" : "secondary"}
                  className="sdl-toggle-btn"
                  data-sdl-released-toggle=""
                  aria-pressed={releasedOnly}
                  aria-label={upcomingLabel}
                  onClick={() => {
                    save("includeUpcoming", !includeUpcoming);
                    reloadDatasets();
                  }}
                >
                  <Icon icon={faCalendarCheck} />
                </Button>
              </span>
              <span className="sdl-dp-setting-sep" aria-hidden="true" />
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state">{cacheLabel}</span>
                <Button
                  variant={cacheOn ? "primary" : "secondary"}
                  className="sdl-toggle-btn"
                  data-sdl-cache-toggle=""
                  aria-pressed={cacheOn}
                  aria-label={t("dp.settings.readingAria", {
                    state: cacheLabel,
                  })}
                  disabled={cacheForced}
                  onClick={() => {
                    save("cachedOnly", !cacheDefault);
                    reloadDatasets();
                  }}
                >
                  <Icon icon={faHardDrive} />
                </Button>
              </span>
              <span className="sdl-dp-setting-sep" aria-hidden="true" />
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state">
                  {t(`state.${sceneDefault}`)}
                </span>
                <Button
                  variant={STATE_LOOK[sceneDefault].variant}
                  className="sdl-toggle-btn"
                  data-sdl-state-toggle={sceneDefault}
                  aria-label={t(`state.${sceneDefault}`)}
                  onClick={() => {
                    save("sceneState", nextSceneState(sceneDefault));
                    reloadDatasets();
                  }}
                >
                  <Icon icon={STATE_LOOK[sceneDefault].icon} />
                </Button>
              </span>
              <span className="sdl-dp-setting-sep" aria-hidden="true" />
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state">{ownedLabel}</span>
                <Button
                  variant={ownedDefault ? "primary" : "secondary"}
                  className="sdl-toggle-btn"
                  data-sdl-owned-toggle=""
                  aria-pressed={ownedDefault}
                  aria-label={ownedLabel}
                  onClick={() => {
                    save("showOwned", !ownedDefault);
                    reloadDatasets();
                  }}
                >
                  <Icon icon={faBox} />
                </Button>
              </span>
            </span>
          ) : null}
        </Setting>
        <Setting heading={t("dp.settings.performerDefaults")}>
          {/* The performers page's two filters, one row: the gender bucket
            and the other-genders switch, then the library switch. */}
          {loaded ? (
            <span className="sdl-dp-setting-controls sdl-dp-setting-grid">
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state">
                  {genderLabel(perfFilter.gender)}
                </span>
                <PerformerGenderButton
                  gender={perfFilter.gender}
                  onSelect={(gender) => {
                    save("perfGender", gender);
                    reloadDatasets();
                  }}
                />
              </span>
              <span className="sdl-dp-setting-sep" aria-hidden="true" />
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state">
                  {t(
                    perfFilter.trans
                      ? "dp.settings.trans.on"
                      : "dp.settings.trans.off"
                  )}
                </span>
                <PerformerTransButton
                  trans={perfFilter.trans}
                  onSelect={(trans) => {
                    save("perfTrans", trans);
                    reloadDatasets();
                  }}
                />
              </span>
              <span className="sdl-dp-setting-sep" aria-hidden="true" />
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state">
                  {t(
                    perfFilter.lib
                      ? "dp.settings.lib.on"
                      : "dp.settings.lib.off"
                  )}
                </span>
                <PerformerLibraryButton
                  lib={perfFilter.lib}
                  onSelect={(lib) => {
                    save("perfLib", lib);
                    reloadDatasets();
                  }}
                />
              </span>
            </span>
          ) : null}
        </Setting>
        {/* What the dialog does after a decision: a reading preference kept in
          the plugin settings (config/modal-behavior), so it follows the
          reader to any browser. */}
        <Setting
          heading={t("dp.settings.modal")}
          sub={t("dp.settings.modalHint")}
        >
          <Select
            value={currentAfter}
            options={[
              ["close", t("dp.settings.modalClose")],
              ["stay", t("dp.settings.modalStay")],
              ["next", t("dp.settings.modalNext")],
            ]}
            onChange={(value) => {
              const next = value as AfterDecision;
              const previous = currentAfter;
              setAfter(next);
              setAfterDecision(next).catch(() => {
                setAfter(previous);
                console.warn("[SDL] modal preference not saved");
              });
              discoverBridge().reload?.();
            }}
          />
        </Setting>
        {/* Last row of the card: the overview's modules, edited in a dialog. */}
        <OverviewLayoutSetting
          raw={settings.overviewLayout}
          onSave={(entries) => {
            save("overviewLayout", JSON.stringify(entries));
          }}
        />
        {/* What the scene card's one ribbon slot says, and in what order. */}
        <CardRibbonSetting
          raw={settings.cardRibbon}
          onSave={(entries) => {
            save("cardRibbon", JSON.stringify(entries));
          }}
        />
      </SettingSection>
    </>
  );
}
