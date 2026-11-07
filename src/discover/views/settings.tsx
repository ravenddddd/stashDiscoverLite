/**
 * The Discover page's settings, on Stash's settings layout.
 *
 * Stash's settings panels are a `setting-section` (an `h1` and a `Card`) with
 * `setting` rows: a heading and an optional sub-heading on the left, the
 * control on the right. The controls are Bootstrap's own: `Form.Control` for
 * selects and inputs, `Form.Switch` for booleans. The two stylesheet blocks
 * that shape the rows are copied into the plugin's stylesheet, because Stash
 * ships them with the settings route.
 */
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { Alert, Button, Card, FormControl, FormSwitch } from "@/native/stash";
import { brandNameWith, ignoreStore } from "../bridge";
import { pageActions } from "../context";
import { type BoxLike, resolveSource } from "../data/source";
import {
  capPerActor,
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

/** `SettingSection` from Stash: a heading over a card. */
function SettingSection(props: {
  heading?: string;
  sub?: string;
  children?: unknown;
}): unknown {
  return (
    <div className="setting-section">
      {props.heading ? <h1>{props.heading}</h1> : null}
      {props.sub ? <div className="sub-heading">{props.sub}</div> : null}
      <Card>{props.children}</Card>
    </div>
  );
}

/** `Setting` from Stash: heading on the left, control on the right. */
function Setting(props: {
  heading?: string;
  sub?: string;
  children?: unknown;
}): unknown {
  return (
    <div className="setting">
      <div>
        {props.heading ? <h3>{props.heading}</h3> : null}
        {props.sub ? <div className="sub-heading">{props.sub}</div> : null}
      </div>
      <div>{props.children}</div>
    </div>
  );
}

/** `SelectSetting` from Stash: a `Form.Control` rendered as a select. */
function Select(props: {
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
}): unknown {
  return (
    <FormControl
      className="input-control"
      as="select"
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
    </FormControl>
  );
}

/** `BooleanSetting` from Stash. */
function Switch(props: {
  id: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}): unknown {
  return (
    <FormSwitch
      id={props.id}
      checked={props.checked}
      onChange={() => props.onChange(!props.checked)}
    />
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
    <FormControl
      className="input-control"
      type="number"
      min={0}
      max={3650}
      step={1}
      value={value}
      onChange={(event: Event) => {
        setValue((event.target as HTMLInputElement).value);
      }}
      onBlur={apply}
    />
  );
}

/** The overview-module switches, row counts and ordering. */
function ModulesSection(): unknown {
  const order = moduleOrder();
  const rows = overviewRows();
  const merged = mergeTrendPreview();

  return (
    <SettingSection heading={t("dp.settings.modules")}>
      <Setting heading={t("dp.settings.merge")}>
        <Switch
          id="sdr-dp-merge"
          checked={merged}
          onChange={(on) => {
            const patch: Record<string, unknown> = { mergeTrendPreview: on };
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
      </Setting>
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
            <Setting
              key={def.id}
              heading={isPair ? t("dp.settings.merged") : t(def.label)}
            >
              <span className="sdr-dp-setting-controls">
                <Switch
                  id={`sdr-dp-mod-${def.id}`}
                  checked={shown}
                  onChange={(on) => {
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
                <Button
                  className="minimal"
                  title={t("dp.settings.moveUp")}
                  disabled={low <= 0}
                  onClick={() => move(-1)}
                >
                  ↑
                </Button>
                <Button
                  className="minimal"
                  title={t("dp.settings.moveDown")}
                  disabled={high < 0 || high >= order.length - 1}
                  onClick={() => move(1)}
                >
                  ↓
                </Button>
              </span>
            </Setting>
          );
        }
      )}
    </SettingSection>
  );
}

export function SettingsView(): unknown {
  const prefs = dpPrefs();
  const [warning, setWarning] = React.useState<string | null>(null);
  const ignCnt = (
    ignoreStore() as unknown as IgnoreCounter | undefined
  )?.count?.() || { scenes: 0, performers: 0 };
  const studio = dpStudioBadge();
  const duration = dpDurBadge();
  const position = dpBadgePos();
  // Writes the preferences, then repaints the page's attributes and the two
  // linked selects.
  const applyBadges = (patch: Record<string, unknown>) => {
    dpSetPrefs(patch);
    pageActions().applyBadgePrefs();
    pageActions().render();
  };

  return (
    <div className="sdr-dp-settings">
      {warning ? <Alert variant="danger">{warning}</Alert> : null}

      {/* The ignored manager leads: it is what this page most wants found. */}
      <SettingSection heading="">
        <Setting
          heading={t("dp.settings.ignoredCount", {
            scenes: ignCnt.scenes,
            performers: ignCnt.performers,
          })}
        >
          <Button
            variant="secondary"
            onClick={() => pageActions().switchView("ignored")}
          >
            {t("dp.settings.manageIgnored")}
          </Button>
        </Setting>
      </SettingSection>

      <SettingSection heading={t("dp.settings.general")}>
        <Setting heading={t("dp.settings.source")}>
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
        </Setting>
        <Setting
          heading={t("dp.settings.lookback")}
          sub={t("dp.settings.lookbackHint")}
        >
          <LookbackInput />
        </Setting>
        <Setting
          heading={t("dp.settings.preview")}
          sub={t("dp.settings.previewHint")}
        >
          <Switch
            id="sdr-dp-preview"
            checked={notifyPreviewScenes()}
            onChange={(on) => {
              dpSetPrefs({ notifyPreviewScenes: !!on });
              pageActions().render();
            }}
          />
        </Setting>
        <Setting>
          <ImportButton />
        </Setting>
      </SettingSection>

      <SettingSection
        heading={t("dp.settings.badges")}
        sub={t("dp.settings.badgesHint")}
      >
        <Setting heading={t("dp.settings.studioBadge")}>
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
              applyBadges(
                value === "tl"
                  ? { studioBadge: value, badgePos: "bl" }
                  : { studioBadge: value }
              );
            }}
          />
        </Setting>
        {/* Duration at the bottom right (native .scene-specs-overlay): the
            text form is the current white-on-shadow. */}
        <Setting heading={t("dp.settings.durationBadge")}>
          <Select
            value={duration}
            options={[
              ["none", t("dp.settings.hidden")],
              ["text", t("dp.settings.text")],
              ["badge", t("dp.settings.pill")],
            ]}
            onChange={(value) => applyBadges({ durBadge: value })}
          />
        </Setting>
        <Setting heading={t("dp.settings.badgePos")}>
          <Select
            value={position}
            options={[
              ["tl", t("dp.settings.topLeft")],
              ["bl", t("dp.settings.bottomLeft")],
            ]}
            onChange={(value) => {
              // The custom badge wants the top left → the studio badge (if it
              // is there too) moves to the top right.
              applyBadges(
                value === "tl" && dpStudioBadge() === "tl"
                  ? { badgePos: value, studioBadge: "tr" }
                  : { badgePos: value }
              );
            }}
          />
        </Setting>
      </SettingSection>

      <SettingSection heading={t("dp.settings.limits")}>
        <Setting heading={t("dp.settings.capPerActor")}>
          <Select
            value={String(capPerActor())}
            options={Array.from({ length: 10 }, (_, index) => [
              String(index + 1),
              String(index + 1),
            ])}
            onChange={(next) => {
              dpSetPrefs({ capPerActor: Number.parseInt(next, 10) });
              // The cap applies while the pipeline runs → clear the results
              // and recompute from the cached scenes.
              state.d.latest = null;
              state.err.latest = null;
              pageActions().ensureData(["latest"]);
              pageActions().render();
            }}
          />
        </Setting>
      </SettingSection>

      <ModulesSection />

      {/* Reset to defaults: clears prefs (order/modules/rows/source/perPage/
          sort/mode all return to default; the notify keys are theirs, so the
          reader's choice stays). */}
      <div className="sdr-dp-reset">
        <Button
          variant="secondary"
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
        </Button>
      </div>
    </div>
  );
}
