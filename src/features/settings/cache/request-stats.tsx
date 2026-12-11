/**
 * The source request statistics: one card under the sync panel.
 *
 * `stats.box` answers for one range — the presets ask for 24 hours or 7 days,
 * the calendar asks for the dates the reader picked — and the card re-reads on
 * every change. The log itself has no automatic retention and no clear
 * action: its rows stay for as long as the database, so the card is a
 * read-only view.
 *
 * The shape follows Stash's settings: a heading with an icon control, rows
 * with a heading on the left and the value on the right, a collapsible detail
 * section (the same DOM `SettingGroup` renders), and tables in the scraper
 * page's look.
 */
import DatePicker from "react-datepicker";
import { readRequestStats, type RequestStats } from "@/api/stats";
import { getStashBoxes } from "@/data/source-rows";
import { boxNameForEndpoint } from "@/lib/box-name";
import { formatDate, getLocale, resolveLocale, t } from "@/lib/i18n";
import { LoadingIndicator } from "@/native/components/Shared/LoadingIndicator";
import {
  Button,
  ButtonGroup,
  Collapse,
  faCalendar,
  faChevronDown,
  faChevronUp,
  Icon,
  OverlayTrigger,
  Table as NativeTable,
  Tooltip,
} from "@/native/stash";
import { React } from "@/ui/react";
import { SettingSection } from "../fields/setting-section";
import {
  Bars,
  countText,
  durationText,
  Metric,
  Metrics,
  sizeText,
  StatsRefresh,
} from "../fields/stat-tile";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

type WindowId = "day" | "week" | "custom";

/** The raw identifier behind each translated label; unknown ones show raw. */
const OP_LABEL_KEYS: Record<string, string> = {
  queryScenes: "sdl.settings.stats.op.queryScenes",
  "queryScenes.count": "sdl.settings.stats.op.count",
  searchScenes: "sdl.settings.stats.op.searchScenes",
  findScene: "sdl.settings.stats.op.findScene",
  findPerformer: "sdl.settings.stats.op.findPerformer",
  findPerformers: "sdl.settings.stats.op.findPerformers",
  findStudio: "sdl.settings.stats.op.findStudio",
  findTag: "sdl.settings.stats.op.findTag",
  version: "sdl.settings.stats.op.version",
};

/**
 * The caller column's labels.
 *
 * The backend records a caller per process (`backend/entry/main.py`): a store
 * op's own name, `task <name>`, the daemon's `import`, or the mode. A caller
 * that talks to a source should be translated here; one that does not (or
 * that nobody has mapped) shows its raw id, so add an entry when an op starts
 * making source requests.
 */
const CALLER_LABEL_KEYS: Record<string, string> = {
  "catalog.stream": "sdl.settings.stats.caller.stream",
  "catalog.latest": "sdl.settings.stats.caller.latest",
  "catalog.search": "sdl.settings.stats.caller.catalogSearch",
  "box.profile": "sdl.settings.stats.caller.profile",
  "box.studio": "sdl.settings.stats.caller.studio",
  "box.tag": "sdl.settings.stats.caller.tag",
  "box.refresh_scene": "sdl.settings.stats.caller.refresh",
  "sources.list": "sdl.settings.stats.caller.sources",
  "task sync": "sdl.settings.stats.caller.sync",
  "task scan": "sdl.settings.stats.caller.scan",
  import: "sdl.settings.stats.caller.import",
  "downloads.refresh": "sdl.settings.stats.caller.downloadSteps",
  "entity.import": "sdl.settings.stats.caller.entityImport",
};

/** The date-time field a bucket's peak is counted in. */
const UNIT_FIELD: Record<string, "hour" | "day" | "weekOfYear" | "month"> = {
  hour: "hour",
  day: "day",
  week: "weekOfYear",
  month: "month",
};

/** The bucket's unit name in the interface language, from Intl itself. */
function unitName(bucket: string): string {
  const field = UNIT_FIELD[bucket] ?? "hour";
  try {
    return (
      new Intl.DisplayNames([resolveLocale(getLocale())], {
        type: "dateTimeField",
      }).of(field) ?? bucket
    );
  } catch {
    return bucket || "hour";
  }
}

/** The bar strip's own heading for each unit. */
function labelOf(map: Record<string, string>, raw: string): string {
  const key = map[raw] ?? map[raw.toLowerCase()];
  return key ? t(key) : raw || "—";
}

/** `Sep 1` for a day bucket, `Sep 1, 14:00` for an hour one, `Sep 2026` for a month one. */
function bucketLabel(at: number, withTime: boolean, monthOnly = false): string {
  return formatDate(
    at,
    withTime
      ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
      : monthOnly
        ? { year: "numeric", month: "short" }
        : { month: "short", day: "numeric" }
  );
}

/** A translated label with the raw identifier in its tooltip. */
function RawLabel(props: { id: string; raw: string; label: string }): unknown {
  return (
    <OverlayTrigger overlay={<Tooltip id={props.id}>{props.raw}</Tooltip>}>
      <span title={props.raw}>{props.label}</span>
    </OverlayTrigger>
  );
}

function Table(props: {
  head: readonly string[];
  children?: unknown;
}): unknown {
  return (
    <NativeTable striped className="sdl-stats-table">
      <thead>
        <tr>
          {props.head.map((cell) => (
            <th key={cell}>{cell}</th>
          ))}
        </tr>
      </thead>
      <tbody>{props.children}</tbody>
    </NativeTable>
  );
}

function MissingRow(props: { columns: number }): unknown {
  return (
    <tr>
      <td colSpan={props.columns} className="sdl-stats-none text-muted">
        {t("sdl.settings.stats.state.noRows")}
      </td>
    </tr>
  );
}

export function RequestStatsSection(): unknown {
  const [stats, setStats] = React.useState<RequestStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [names, setNames] = React.useState<Record<string, string>>({});
  const [window, setWindow] = React.useState<WindowId>("day");
  const [custom, setCustom] = React.useState<{
    from: number;
    to: number;
  } | null>(null);
  const [draft, setDraft] = React.useState<[Date | null, Date | null]>([
    null,
    null,
  ]);
  const [details, setDetails] = React.useState(false);
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    setLoading(true);
    const end = Date.now();
    // "7 days" is seven calendar days including today, so the strip has
    // seven bars; "24 hours" is a rolling day, whose edge hours are partial.
    const start = new Date(end);
    start.setHours(0, 0, 0, 0);
    const from =
      window === "custom" && custom
        ? custom.from
        : window === "week"
          ? start.getTime() - 6 * DAY
          : end - DAY;
    const to = window === "custom" && custom ? custom.to : end;
    readRequestStats({ from, to })
      .then((value) => {
        if (live) setStats(value);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [window, custom, tick]);

  React.useEffect(() => {
    let live = true;
    getStashBoxes()
      .then((boxes) => {
        if (!live) return;
        const map: Record<string, string> = {};
        for (const box of boxes) {
          if (box?.endpoint) {
            map[box.endpoint] = boxNameForEndpoint(box.endpoint, box.name);
          }
        }
        setNames(map);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const refresh = (): void => setTick((value) => value + 1);

  /** The picked days, as a local-midnight to end-of-day window. */
  const applyRange = (start: Date, end: Date): void => {
    const from = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate()
    ).getTime();
    const to =
      new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1).getTime() -
      1;
    setCustom({ from, to });
    setWindow("custom");
  };

  /** Start a new selection from the current custom range, if there is one. */
  const openRange = (): void => {
    setDraft(
      custom ? [new Date(custom.from), new Date(custom.to - 1)] : [null, null]
    );
  };

  const nameOf = (endpoint: string): string =>
    names[endpoint] || boxNameForEndpoint(endpoint);

  const heading = t("sdl.settings.section.stats");
  const refreshControl = (
    <StatsRefresh
      label={t("sdl.settings.general.refresh")}
      disabled={loading}
      onClick={refresh}
    />
  );

  if (!stats) {
    return (
      <SettingSection heading={heading} action={refreshControl}>
        {loading ? (
          <LoadingIndicator />
        ) : (
          <div className="sdl-stats-empty text-muted">
            <span className="sdl-stats-none text-muted">
              {t("sdl.settings.general.statisticsUnavailable")}
            </span>
          </div>
        )}
      </SettingSection>
    );
  }

  const current = stats.summary;
  const rateHeading = t("sdl.settings.stats.chart.rate", {
    unit: unitName(stats.bucket),
  });
  const peakUnit = t("sdl.settings.stats.chart.unit", {
    unit: unitName(stats.bucket),
  });

  const metrics = [
    [t("sdl.settings.stats.metric.requests"), countText(current.requests)],
    [t("sdl.settings.stats.metric.errors"), countText(current.errors)],
    [t("sdl.settings.stats.metric.retries"), countText(current.retries)],
    [t("sdl.settings.stats.metric.ratelimit"), countText(current.ratelimit)],
    [
      t("sdl.settings.stats.metric.avgDuration"),
      durationText(current.avg_duration_ms),
    ],
    [t("sdl.settings.stats.metric.returned"), countText(current.returned)],
    [t("sdl.settings.stats.metric.bytes"), sizeText(current.bytes)],
    [
      t("sdl.settings.stats.metric.peak"),
      `${countText(current.busiest)} ${peakUnit}`,
    ],
  ] as const;

  const counts = stats.buckets.map((bucket) => bucket.requests);
  const barLabels = stats.buckets.map((bucket) =>
    t("sdl.settings.stats.chart.tip", {
      when: bucketLabel(
        bucket.at,
        stats.bucket === "hour",
        stats.bucket === "month"
      ),
      count: countText(bucket.requests),
    })
  );
  const withTime = stats.bucket === "hour";
  const barsHeading =
    window === "custom" && custom
      ? `${bucketLabel(custom.from, false)} – ${bucketLabel(custom.to, false)}`
      : window === "week"
        ? t("sdl.settings.stats.control.daily")
        : t("sdl.settings.stats.control.hourly");
  const from = bucketLabel(stats.from, withTime);
  const to = bucketLabel(stats.to, withTime);

  return (
    <SettingSection heading={heading} action={refreshControl}>
      <div className="setting sdl-stats-summary">
        <ButtonGroup size="sm" className="sdl-stats-window sdl-segmented">
          <DatePicker
            selectsRange
            startDate={draft[0]}
            endDate={draft[1]}
            onChange={(dates: [Date | null, Date | null] | null) => {
              const [start, end] = dates ?? [null, null];
              setDraft([start, end]);
              if (start && end) applyRange(start, end);
            }}
            onCalendarOpen={openRange}
            maxDate={new Date()}
            dateFormat="yyyy-MM-dd"
            // The settings card clips its overflow for its rounded corners;
            // an absolutely-positioned calendar would be cut at the card's
            // bottom. Fixed positioning keeps it over the whole page.
            popperProps={{ strategy: "fixed" }}
            popperPlacement="bottom-start"
            showMonthDropdown
            showYearDropdown
            scrollableMonthYearDropdown
            yearDropdownItemNumber={100}
            customInput={
              <Button
                variant={window === "custom" ? "primary" : "secondary"}
                size="sm"
                className="sdl-stats-calendar"
                aria-label={t("sdl.settings.stats.control.customRange")}
                title={t("sdl.settings.stats.control.customRange")}
              >
                <Icon icon={faCalendar} />
              </Button>
            }
          />
          <Button
            variant={window === "day" ? "primary" : "secondary"}
            size="sm"
            onClick={() => {
              setCustom(null);
              setDraft([null, null]);
              setWindow("day");
            }}
          >
            {t("sdl.settings.stats.control.hourly")}
          </Button>
          <Button
            variant={window === "week" ? "primary" : "secondary"}
            size="sm"
            onClick={() => {
              setCustom(null);
              setDraft([null, null]);
              setWindow("week");
            }}
          >
            {t("sdl.settings.stats.control.daily")}
          </Button>
        </ButtonGroup>
        <Metrics>
          {metrics.map(([label, value]) => (
            <Metric key={label} label={label} value={value} />
          ))}
        </Metrics>
      </div>

      <div className="setting">
        <div>
          <h3>{barsHeading}</h3>
          <div className="sub-heading">{rateHeading}</div>
        </div>
        <div>
          <Bars counts={counts} labels={barLabels} from={from} to={to} />
        </div>
      </div>

      <div
        className="setting sdl-stats-details"
        onClick={() => setDetails((open) => !open)}
      >
        <div>
          <h3>{t("sdl.settings.stats.control.details")}</h3>
        </div>
        <Button
          className="minimal sdl-stats-caret"
          aria-expanded={details}
          aria-controls="sdl-stats-details"
          aria-label={t("sdl.settings.stats.control.details")}
          onClick={(event: { stopPropagation(): void }) => {
            event.stopPropagation();
            setDetails((open) => !open);
          }}
        >
          <Icon icon={details ? faChevronUp : faChevronDown} />
        </Button>
      </div>

      <Collapse in={details}>
        <div id="sdl-stats-details" className="sdl-collapsible">
          <Table
            head={[
              t("sdl.settings.general.source"),
              t("sdl.settings.stats.metric.requests"),
              t("sdl.settings.stats.metric.errors"),
              t("sdl.settings.stats.metric.avgDuration"),
              t("sdl.settings.stats.metric.returned"),
            ]}
          >
            {stats.by_endpoint.length === 0 ? (
              <MissingRow columns={5} />
            ) : (
              stats.by_endpoint.map((row) => (
                <tr key={row.endpoint}>
                  <td>{nameOf(row.endpoint)}</td>
                  <td>{countText(row.requests)}</td>
                  <td>{countText(row.errors)}</td>
                  <td>{durationText(row.avg_duration_ms)}</td>
                  <td>{countText(row.returned)}</td>
                </tr>
              ))
            )}
          </Table>

          <Table
            head={[
              t("sdl.settings.stats.column.op"),
              t("sdl.settings.stats.metric.requests"),
              t("sdl.settings.stats.metric.errors"),
              t("sdl.settings.stats.column.avgPerPage"),
              t("sdl.settings.stats.column.avgReturned"),
              t("sdl.settings.stats.metric.avgDuration"),
            ]}
          >
            {stats.by_op.length === 0 ? (
              <MissingRow columns={6} />
            ) : (
              stats.by_op.map((row) => (
                <tr key={row.op}>
                  <td>
                    <RawLabel
                      id={`sdl-op-${row.op}`}
                      raw={row.op}
                      label={labelOf(OP_LABEL_KEYS, row.op)}
                    />
                  </td>
                  <td>{countText(row.requests)}</td>
                  <td>{countText(row.errors)}</td>
                  <td>
                    {row.avg_per_page === null ? "—" : String(row.avg_per_page)}
                  </td>
                  <td>
                    {row.avg_returned === null ? "—" : String(row.avg_returned)}
                  </td>
                  <td>{durationText(row.avg_duration_ms)}</td>
                </tr>
              ))
            )}
          </Table>

          <Table
            head={[
              t("sdl.settings.stats.column.caller"),
              t("sdl.settings.stats.metric.requests"),
              t("sdl.settings.stats.metric.errors"),
              t("sdl.settings.stats.metric.returned"),
            ]}
          >
            {stats.by_caller.length === 0 ? (
              <MissingRow columns={4} />
            ) : (
              stats.by_caller.map((row) => (
                <tr key={row.caller}>
                  <td>
                    <RawLabel
                      id={`sdl-caller-${row.caller}`}
                      raw={row.caller}
                      label={labelOf(CALLER_LABEL_KEYS, row.caller)}
                    />
                  </td>
                  <td>{countText(row.requests)}</td>
                  <td>{countText(row.errors)}</td>
                  <td>{countText(row.returned)}</td>
                </tr>
              ))
            )}
          </Table>
        </div>
      </Collapse>
    </SettingSection>
  );
}
