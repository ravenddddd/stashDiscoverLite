/**
 * The plugin card: the sources the page reads, what new readers start with,
 * and the counts of what is ignored.
 *
 * Stash's settings layout is a `setting-section` (an `h1` and a `Card`) with
 * `setting` rows: a heading and an optional sub-heading on the left, the
 * control on the right. The layout classes come from Stash's own settings
 * route, which ships them with the stylesheets this page copies.
 */
import { inclusionLabel, sceneToggleLabel } from "@/config/filter-labels";
import {
  sceneLibraryIncluded,
  performerFilterValues,
  releasedOnlyOf,
  savedPerformerShape,
  sceneFilterValues,
  sceneStateOf,
} from "@/config/list-preferences";
import { nextSceneState } from "@/config/scene-state";
import { uiLocaleOf } from "@/config/ui-locale";
import { IconToggle } from "@/ui/filters/icon-toggle";
import { STATE_LOOK } from "@/ui/filters/state-filter-button";
import {
  genderLabel,
  genderValuesFor,
  performerLibraryValuesFor,
} from "@/config/performer-filter";
import {
  PerformerGenderButton,
  PerformerLibraryButton,
  PerformerTransButton,
} from "@/ui/filters/performer-filter-buttons";
import { formatDisplayName, LOCALES, t } from "@/lib/i18n";
import { React } from "@/ui/react";
import {
  Button,
  faBox,
  faCalendarCheck,
  faRotate,
  FormattedMessage,
  Icon,
  RouterLink,
} from "@/native/stash";
import { SourceOrderList } from "../sources/source-order-list";
import {
  favoriteDoneText,
  ImportFavoritesSection,
  type ImportFavoritesResult,
} from "@/features/settings/import/favorites";
import { entityStates } from "@/api/entity-states";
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
import { toastSaveFailed } from "../save-failure";
import type { StashBox } from "@/data/source-rows";
import { Setting, SettingSection } from "../fields/setting-section";
import { Select } from "./controls";
import { useSettingsForm } from "./form";
import { reloadDatasets } from "./shared";
import { OverviewLayoutSetting } from "../overview/layout-dialog";
import { CardRibbonSetting } from "../cards/ribbon-dialog";

/** Each catalog's name in its own language, as Stash's own picker shows it. */
const LANGUAGE_NAMES: Array<[string, string]> = LOCALES.map((code) => [
  code,
  formatDisplayName("language", code, code),
]);

/** The language row's choices: automatic first, then one per catalog. */
function languageOptions(): Array<[string, string]> {
  return [["", t("sdl.settings.browsing.language.auto")], ...LANGUAGE_NAMES];
}

export function PluginSettingsSection(): unknown {
  const { settings, loaded, save } = useSettingsForm();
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
    discoverBridge().setBoxes?.(usable as StashBox[]);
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
  const sceneDefaults = sceneFilterValues(settings);
  const releasedOnly = releasedOnlyOf(sceneDefaults.released);
  const includeUpcoming = !releasedOnly;
  const upcomingLabel = sceneToggleLabel(
    includeUpcoming,
    "sdl.filter.scene.release.upcoming"
  );
  const sceneDefault = sceneStateOf(sceneDefaults.states) ?? "normal";
  const performerValues = performerFilterValues(settings);
  const performerFilter = savedPerformerShape(settings);
  const ownedDefault = sceneLibraryIncluded(sceneDefaults.library);
  const ownedLabel = sceneToggleLabel(ownedDefault, "sdl.filter.scene.owned");
  const currentAfter = after ?? parseAfterDecision(settings.modalAfter);

  return (
    <>
      <SettingSection heading={t("sdl.settings.section.plugin")}>
        {/* The sources are a list, not one row's control: the order and the
          switches together decide what every read uses. The add button opens
          Stash's own metadata-providers tab; the stash-box section carries
          `id="stash-boxes"`, which the browser's fragment scrolling honours. */}
        <div className="setting sdl-setting-block">
          <div>
            <h3>{t("sdl.settings.general.source")}</h3>
            <div className="sub-heading">
              {t("sdl.settings.plugin.source.hint")}
            </div>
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
                className={refreshingAll ? "fa-spin" : undefined}
              />
              {t("sdl.settings.plugin.source.refresh")}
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
              sourceRows ?? ((discoverBridge().boxes?.() ?? []) as StashBox[])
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
            discoverBridge().toast?.(favoriteDoneText(result));
            reloadDatasets();
          }}
        />
      </SettingSection>
      {/* How the plugin reads: the lists' opening filters, what a mark does,
          and the two layouts the pages draw from. */}
      <SettingSection heading={t("sdl.settings.section.browsing")}>
        {/* The plugin's own text only: Stash's interface, and the `tn()`
          words taken from it, stay in Stash's language. Automatic follows the
          bridge; a catalog code fixes one language for the plugin. */}
        <Setting heading={t("sdl.settings.browsing.language")}>
          <Select
            value={uiLocaleOf(settings) ?? ""}
            options={languageOptions()}
            onChange={(value) => save("uiLocale", value)}
          />
        </Setting>
        <Setting heading={t("sdl.settings.browsing.defaults.scene")}>
          {/* One row of scene defaults: the unreleased toggle, the read source
            and the scene filter's default state. */}
          {loaded ? (
            <span className="sdl-dp-setting-controls sdl-dp-setting-grid">
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state text-muted">
                  {upcomingLabel}
                </span>
                <IconToggle
                  icon={faCalendarCheck}
                  label={upcomingLabel}
                  variant={releasedOnly ? "primary" : "secondary"}
                  pressed={releasedOnly}
                  dataAttr="data-sdl-released-toggle"
                  onClick={() => {
                    save(
                      "sceneFilter",
                      JSON.stringify({
                        ...sceneDefaults,
                        released: releasedOnly ? [] : ["released"],
                      })
                    );
                    reloadDatasets();
                  }}
                />
              </span>
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state text-muted">
                  {t(`sdl.filter.scene.state.${sceneDefault}`)}
                </span>
                <IconToggle
                  icon={STATE_LOOK[sceneDefault].icon}
                  label={t(`sdl.filter.scene.state.${sceneDefault}`)}
                  variant={STATE_LOOK[sceneDefault].variant}
                  dataAttr="data-sdl-state-toggle"
                  dataValue={sceneDefault}
                  onClick={() => {
                    save(
                      "sceneFilter",
                      JSON.stringify({
                        ...sceneDefaults,
                        scene_state: [nextSceneState(sceneDefault)],
                      })
                    );
                    reloadDatasets();
                  }}
                />
              </span>
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state text-muted">
                  {ownedLabel}
                </span>
                <IconToggle
                  icon={faBox}
                  label={ownedLabel}
                  variant={ownedDefault ? "primary" : "secondary"}
                  pressed={ownedDefault}
                  dataAttr="data-sdl-owned-toggle"
                  onClick={() => {
                    save(
                      "sceneFilter",
                      JSON.stringify({
                        ...sceneDefaults,
                        library: ownedDefault ? ["missing"] : [],
                      })
                    );
                    reloadDatasets();
                  }}
                />
              </span>
            </span>
          ) : null}
        </Setting>
        <Setting heading={t("sdl.settings.browsing.defaults.performer")}>
          {/* The performers page's two filters, one row: the gender bucket
            and the other-genders switch, then the library switch. */}
          {loaded ? (
            <span className="sdl-dp-setting-controls sdl-dp-setting-grid">
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state text-muted">
                  {genderLabel(performerFilter.gender)}
                </span>
                <PerformerGenderButton
                  gender={performerFilter.gender}
                  onSelect={(gender) => {
                    save(
                      "performerFilter",
                      JSON.stringify({
                        ...performerValues,
                        gender: genderValuesFor(gender, performerFilter.trans),
                      })
                    );
                    reloadDatasets();
                  }}
                />
              </span>
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state text-muted">
                  {inclusionLabel(
                    performerFilter.trans,
                    "sdl.filter.performer.transgender"
                  )}
                </span>
                <PerformerTransButton
                  trans={performerFilter.trans}
                  onSelect={(trans) => {
                    save(
                      "performerFilter",
                      JSON.stringify({
                        ...performerValues,
                        gender: genderValuesFor(performerFilter.gender, trans),
                      })
                    );
                    reloadDatasets();
                  }}
                />
              </span>
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state text-muted">
                  {inclusionLabel(
                    performerFilter.lib,
                    "sdl.filter.performer.owned"
                  )}
                </span>
                <PerformerLibraryButton
                  lib={performerFilter.lib}
                  onSelect={(lib) => {
                    save(
                      "performerFilter",
                      JSON.stringify({
                        ...performerValues,
                        library: performerLibraryValuesFor(lib),
                      })
                    );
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
          heading={t("sdl.settings.plugin.sceneDialog")}
          sub={t("sdl.settings.plugin.sceneDialog.hint")}
        >
          <Select
            value={currentAfter}
            options={[
              ["close", t("sdl.settings.plugin.sceneDialog.close")],
              ["stay", t("sdl.settings.plugin.sceneDialog.stay")],
              ["next", t("sdl.settings.plugin.sceneDialog.next")],
            ]}
            onChange={(value) => {
              const next = value as AfterDecision;
              const previous = currentAfter;
              setAfter(next);
              setAfterDecision(next).catch(() => {
                setAfter(previous);
                toastSaveFailed();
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
