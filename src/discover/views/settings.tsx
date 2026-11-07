/**
 * The Discover page's settings: the ignore entry, the source, the lookback
 * window, the notification switches, the card badges, the display limits and
 * the overview module order. Every change applies immediately and is stored in
 * the page's preferences.
 */
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { brandNameWith, ignoreStore } from "../bridge";
import { pageActions } from "../context";
import { type BoxLike, resolveSource } from "../data/source";
import {
  capPerActor,
  capPerStudio,
  DP_LOOKBACK_DEFAULT,
  dpPrefs,
  dpRecentDays,
  dpSetPrefs,
  LS_PREFIX,
  notifyPreviewScenes,
  pageState as state,
} from "../state";
import { storePrefsReset } from "../stores";
import { dpBadgePos, dpDurBadge, dpStudioBadge } from "../ui/badges";
import { ImportButton } from "./follow";
import {
  MODULE_DEFS,
  mergeTrendPreview,
  moduleOrder,
  moduleShown,
  moveModule,
  moveModulePair,
  overviewRows,
  pairAdjacentOrder,
} from "./overview";

/** The part of the ignore store the settings card reads. */
interface IgnoreCounter {
  count(): { scenes: number; performers: number };
}

/** The latest dataset as the source select reads it. */
interface LatestSource {
  source?: { endpoint?: string; name?: string };
}

/** The switch on the right of a settings row. */
function Switch(props: {
  checked: boolean;
  onChange: (on: boolean) => void;
  ariaLabel?: string;
}): unknown {
  return (
    <label className="sdr-dp-switch">
      <input
        type="checkbox"
        checked={props.checked}
        aria-label={props.ariaLabel}
        onChange={(event: Event) => {
          props.onChange((event.target as HTMLInputElement).checked);
        }}
      />
      <span className="sdr-dp-switch-track" />
    </label>
  );
}

function Row(props: { label: string; children?: unknown }): unknown {
  return (
    <div className="sdr-dp-setrow">
      <span className="sdr-dp-setname">{props.label}</span>
      {props.children}
    </div>
  );
}

function Select(props: {
  value: string;
  options: Array<[string, string]>;
  className?: string;
  onChange: (value: string) => void;
}): unknown {
  return (
    <select
      className={props.className || "sdr-dp-setsel"}
      value={props.value}
      onChange={(event: Event) => {
        props.onChange((event.target as HTMLSelectElement).value);
      }}
    >
      {props.options.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}

/** The source value the select shows: the loaded source, else the stored one. */
function sourceValue(prefs: Record<string, unknown>): string {
  const latest = state.d.latest as LatestSource | null;
  if (latest?.source) {
    return latest.source.endpoint || latest.source.name || "";
  }
  if (prefs.source) {
    // Older versions stored the box name; resolve it to an endpoint here.
    const chosen = resolveSource(state.boxes as BoxLike[], null);
    return chosen?.endpoint || String(prefs.source || "");
  }
  return "";
}

/** Clears the datasets and asks for them again, after a setting changed. */
function reloadDatasets(): void {
  state.d = {};
  state.err = {};
  state.fetchedAt = 0;
  state.page = 1;
  pageActions().ensureViewData();
  pageActions().render();
}

/** The lookback input applies on blur, as the change event did. */
function LookbackInput(): unknown {
  const [value, setValue] = React.useState(() => String(dpRecentDays()));
  const apply = () => {
    let days = Number.parseInt(value, 10);
    if (Number.isNaN(days) || days < 0) days = DP_LOOKBACK_DEFAULT;
    if (days > 3650) days = 3650;
    setValue(String(days));
    dpSetPrefs({ recentDays: days });
    reloadDatasets();
  };
  return (
    <input
      type="number"
      min={0}
      max={3650}
      step={1}
      className="sdr-dp-setsel num"
      value={value}
      onChange={(event: Event) => {
        setValue((event.target as HTMLInputElement).value);
      }}
      onBlur={apply}
    />
  );
}

/** The three card-badge selects, with their corner linkage. */
function BadgeSection(): unknown {
  const studio = dpStudioBadge();
  const duration = dpDurBadge();
  const position = dpBadgePos();
  // Writes the preferences, then repaints the page's attributes and the two
  // linked selects.
  const apply = (patch: Record<string, unknown>) => {
    dpSetPrefs(patch);
    pageActions().applyBadgePrefs();
    pageActions().render();
  };
  return (
    <>
      <h3 className="sdr-dp-set-h">{t("dp.settings.badges")}</h3>
      <div className="sdr-dp-set-box">
        <Row label={t("dp.settings.studioBadge")}>
          <Select
            value={studio}
            options={[
              ["none", t("dp.settings.hidden")],
              ["tr", t("dp.settings.topRight")],
              ["tl", t("dp.settings.topLeft")],
            ]}
            onChange={(value) => {
              // The studio took the top left → the custom badge moves to the
              // bottom left.
              apply(
                value === "tl"
                  ? { studioBadge: value, badgePos: "bl" }
                  : { studioBadge: value }
              );
            }}
          />
        </Row>
        {/* Duration at the bottom right (native .scene-specs-overlay): the
            text form is the current white-on-shadow. */}
        <Row label={t("dp.settings.durationBadge")}>
          <Select
            value={duration}
            options={[
              ["none", t("dp.settings.hidden")],
              ["text", t("dp.settings.text")],
              ["badge", t("dp.settings.pill")],
            ]}
            onChange={(value) => apply({ durBadge: value })}
          />
        </Row>
        <Row label={t("dp.settings.badgePos")}>
          <Select
            value={position}
            options={[
              ["tl", t("dp.settings.topLeft")],
              ["bl", t("dp.settings.bottomLeft")],
            ]}
            onChange={(value) => {
              // The custom badge wants the top left → the studio badge (if it
              // is there too) moves to the top right.
              apply(
                value === "tl" && dpStudioBadge() === "tl"
                  ? { badgePos: value, studioBadge: "tr" }
                  : { badgePos: value }
              );
            }}
          />
        </Row>
        <div className="sdr-dp-sethint">{t("dp.settings.badgesHint")}</div>
      </div>
    </>
  );
}

/** The overview-module switches, row counts and ordering. */
function ModulesSection(): unknown {
  const order = moduleOrder();
  const rows = overviewRows();
  const mergeLabel = t("dp.settings.merge");
  const merged = mergeTrendPreview();

  return (
    <>
      <h3 className="sdr-dp-set-h">{t("dp.settings.modules")}</h3>
      <div className="sdr-dp-set-box">
        <Row label={mergeLabel}>
          <Switch
            checked={merged}
            ariaLabel={mergeLabel}
            onChange={(on) => {
              const patch: Record<string, unknown> = {
                mergeTrendPreview: on,
              };
              if (on) {
                // Merged, the two share the order and the row count: they are
                // adjacent, so rows align to Trending.
                patch.order = pairAdjacentOrder("trending", "preview");
                const stored = (dpPrefs().rows || {}) as Record<string, number>;
                stored.trending = rows.trending ?? 1;
                stored.preview = rows.trending ?? 1;
                patch.rows = stored;
              }
              dpSetPrefs(patch);
              pageActions().render();
            }}
          />
        </Row>
        {MODULE_DEFS.filter((def) => !(merged && def.id === "preview")).map(
          (def) => {
            // With merging on, "Upcoming" joins the "Trending" row and shares
            // its switch, rows and order.
            const isPair = merged && def.id === "trending";
            const shown = isPair
              ? moduleShown("trending") && moduleShown("preview")
              : moduleShown(def.id);
            const count = isPair ? rows.trending : rows[def.id] || 1;
            const low = isPair
              ? Math.min(order.indexOf("trending"), order.indexOf("preview"))
              : order.indexOf(def.id);
            const high = isPair
              ? Math.max(order.indexOf("trending"), order.indexOf("preview"))
              : order.indexOf(def.id);
            const move = (direction: number) => {
              if (isPair) moveModulePair("trending", "preview", direction);
              else moveModule(def.id, direction);
            };
            return (
              <div className="sdr-dp-setrow" key={def.id}>
                <label className="sdr-dp-settoggle">
                  <input
                    type="checkbox"
                    checked={shown}
                    onChange={(event: Event) => {
                      const on = (event.target as HTMLInputElement).checked;
                      const modules = (dpPrefs().modules || {}) as Record<
                        string,
                        boolean
                      >;
                      if (isPair) {
                        modules.trending = on;
                        modules.preview = on;
                      } else {
                        modules[def.id] = on;
                      }
                      dpSetPrefs({ modules });
                      pageActions().render();
                    }}
                  />
                  <span>{isPair ? t("dp.settings.merged") : t(def.label)}</span>
                </label>
                <div className="sdr-dp-setctl">
                  <span className="sdr-dp-tool-label">
                    {t("dp.settings.rows")}
                  </span>
                  <Select
                    value={String(count)}
                    options={[
                      ["1", "1"],
                      ["2", "2"],
                      ["3", "3"],
                    ]}
                    onChange={(value) => {
                      const stored = (dpPrefs().rows || {}) as Record<
                        string,
                        number
                      >;
                      const next = Number.parseInt(value, 10);
                      if (isPair) {
                        stored.trending = next;
                        stored.preview = next;
                      } else {
                        stored[def.id] = next;
                      }
                      dpSetPrefs({ rows: stored });
                      pageActions().render();
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    title={t("dp.settings.moveUp")}
                    disabled={low <= 0}
                    onClick={() => move(-1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    title={t("dp.settings.moveDown")}
                    disabled={high < 0 || high >= order.length - 1}
                    onClick={() => move(1)}
                  >
                    ↓
                  </button>
                </div>
              </div>
            );
          }
        )}
      </div>
    </>
  );
}

export function SettingsView(): unknown {
  const prefs = dpPrefs();
  const [warning, setWarning] = React.useState<string | null>(null);
  const ignCnt = (
    ignoreStore() as unknown as IgnoreCounter | undefined
  )?.count?.() || { scenes: 0, performers: 0 };
  const previewLabel = t("dp.settings.preview");

  return (
    <div className="sdr-dp-settings">
      {/* An inline warning when a settings write fails (quota full → the
          change is lost on the next refresh). */}
      {warning ? <div className="sdr-dp-setwarn">{warning}</div> : null}

      {/* The ignored card leads: count on the left, the manager entry on
          the right. It is what the reader most needs to find. */}
      <div className="sdr-dp-set-box sdr-dp-set-ign">
        <div className="sdr-dp-setrow">
          <span className="sdr-dp-setname">
            {t("dp.settings.ignoredCount", {
              scenes: ignCnt.scenes,
              performers: ignCnt.performers,
            })}
          </span>
          {/* Solid, like the selects: a ghost button reads as a placeholder
              that never finished loading. */}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => pageActions().switchView("ignored")}
          >
            {t("dp.settings.manageIgnored")}
          </button>
        </div>
      </div>

      <h3 className="sdr-dp-set-h">{t("dp.settings.general")}</h3>
      <div className="sdr-dp-set-box">
        <Row label={t("dp.settings.source")}>
          <Select
            value={sourceValue(prefs)}
            options={(state.boxes as BoxLike[]).map((box) => [
              box.endpoint,
              brandNameWith(box.endpoint, box.name),
            ])}
            onChange={(value) => {
              if (!dpSetPrefs({ source: value })) {
                setWarning(t("dp.settings.saveFailed"));
              }
              // The badge counts per source; recompute right after switching.
              reloadDatasets();
            }}
          />
        </Row>
        <Row label={t("dp.settings.lookback")}>
          <LookbackInput />
        </Row>
        <div className="sdr-dp-sethint">{t("dp.settings.lookbackHint")}</div>
        <Row label={previewLabel}>
          <Switch
            checked={notifyPreviewScenes()}
            ariaLabel={previewLabel}
            onChange={(on) => {
              dpSetPrefs({ notifyPreviewScenes: !!on });
              pageActions().render();
            }}
          />
        </Row>
        <div className="sdr-dp-sethint">{t("dp.settings.previewHint")}</div>
        <div className="sdr-dp-setrow">
          <ImportButton />
        </div>
      </div>

      <BadgeSection />

      <h3 className="sdr-dp-set-h">{t("dp.settings.limits")}</h3>
      <div className="sdr-dp-set-box">
        {(
          [
            ["capPerActor", t("dp.settings.capPerActor"), capPerActor()],
            ["capPerStudio", t("dp.settings.capPerStudio"), capPerStudio()],
          ] as Array<[string, string, number]>
        ).map(([key, label, value]) => (
          <Row label={label} key={key}>
            <Select
              value={String(value)}
              options={Array.from({ length: 10 }, (_, index) => [
                String(index + 1),
                String(index + 1),
              ])}
              onChange={(next) => {
                dpSetPrefs({ [key]: Number.parseInt(next, 10) });
                // The cap applies while the pipeline runs → clear the results
                // and recompute from the cached scenes.
                state.d.latest = null;
                state.d.studios = null;
                state.err.latest = null;
                state.err.studios = null;
                pageActions().ensureData(["latest", "studios"]);
                pageActions().render();
              }}
            />
          </Row>
        ))}
      </div>

      <ModulesSection />

      {/* Reset to defaults: clears prefs (order/modules/rows/source/perPage/
          sort/mode all return to default; the notify keys are theirs, so the
          reader's choice stays). */}
      <button
        type="button"
        className="btn btn-outline-secondary btn-sm sdr-dp-reset"
        onClick={() => {
          try {
            localStorage.removeItem(`${LS_PREFIX}prefs`);
          } catch {
            /* the reset below still applies */
          }
          storePrefsReset();
          state.sort = "date-desc";
          reloadDatasets();
        }}
      >
        {t("dp.settings.reset")}
      </button>
    </div>
  );
}

/** Mounts the settings view into `container` (the content area, or a test). */
