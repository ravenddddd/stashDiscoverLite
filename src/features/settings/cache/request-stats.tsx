// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The source request statistics: one card under the sync panel.
 *
 * `stats.box` answers for one range — the presets ask for 24 hours or 7 days,
 * the calendar asks for the dates the reader picked — and the card re-reads on
 * every change. The log itself is kept until it is cleared; there is no
 * automatic retention any more, so the clear row below is the only cleanup.
 *
 * The shape follows Stash's settings: a heading with an icon control, rows
 * with a heading on the left and the value on the right, a collapsible detail
 * section (the same DOM `SettingGroup` renders), and tables in the scraper
 * page's look.
 */
import DatePicker from "react-datepicker";
import { clearDatabase } from "@/api/maintenance";
import { pluginErrorMessage } from "@/api/plugin-op";
import { readRequestStats, type RequestStats } from "@/api/stats";
import { getStashBoxes } from "@/config/boxes";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import {
  Button,
  ButtonGroup,
  faCalendar,
  faChevronDown,
  faChevronUp,
  Icon,
  OverlayTrigger,
  Table as NativeTable,
  Tooltip,
} from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { Setting, SettingSection } from "../fields/setting-section";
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
  queryScenes: "dp.stats.op.queryScenes",
  "queryScenes.count": "dp.stats.op.count",
  searchScenes: "dp.stats.op.searchScenes",
  findScene: "dp.stats.op.findScene",
  findPerformer: "dp.stats.op.findPerformer",
  findStudio: "dp.stats.op.findStudio",
  findTag: "dp.stats.op.findTag",
};

const CALLER_LABEL_KEYS: Record<string, string> = {
  "catalog.stream": "dp.stats.caller.stream",
  "box.profile": "dp.stats.caller.profile",
  "box.studio": "dp.stats.caller.studio",
  "box.tag": "dp.stats.caller.tag",
  "box.refresh_scene": "dp.stats.caller.refresh",
  "task sync": "dp.stats.caller.sync",
  "task scan": "dp.stats.caller.scan",
};

/** The unit a range's peak is counted in. */
const PER_UNIT: Record<string, string> = {
  hour: "dp.stats.unit.hour",
  day: "dp.stats.unit.day",
  week: "dp.stats.unit.week",
  month: "dp.stats.unit.month",
};

/** The bar strip's own heading for each unit. */
const REQUESTS_PER: Record<string, string> = {
  hour: "dp.stats.requestsPerHour",
  day: "dp.stats.requestsPerDay",
  week: "dp.stats.requestsPerWeek",
  month: "dp.stats.requestsPerMonth",
};

function labelOf(map: Record<string, string>, raw: string): string {
  const key = map[raw] ?? map[raw.toLowerCase()];
  return key ? t(key) : raw || "—";
}

/** `Sep 1` for a day bucket, `Sep 1, 14:00` for an hour one. */
function bucketLabel(at: number, withTime: boolean): string {
  return new Intl.DateTimeFormat(
    undefined,
    withTime
      ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
      : { month: "short", day: "numeric" }
  ).format(new Date(at));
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
      <td colSpan={props.columns} className="sdl-stats-none">
        {t("dp.stats.noRows")}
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
  const [clearing, setClearing] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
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

  /**
   * The request log is kept until it is cleared, so this is its only
   * cleanup: a clean slate before a measured run, or dropping the URLs.
   */
  const clearLog = (): void => {
    setClearing(true);
    clearDatabase({ what: "requests" })
      .then(() => {
        toast(t("dp.db.done"));
        refresh();
      })
      .catch((error: unknown) => {
        toast(t("dp.db.failed", { message: pluginErrorMessage(error) }), {
          variant: "danger",
        });
      })
      .finally(() => {
        setClearing(false);
        setConfirmOpen(false);
      });
  };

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

  const heading = t("dp.stats.heading");
  const refreshControl = (
    <StatsRefresh
      label={t("dp.stats.refresh")}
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
          <div className="sdl-stats-empty">
            <span className="sdl-stats-none">{t("dp.stats.unavailable")}</span>
          </div>
        )}
      </SettingSection>
    );
  }

  const current = stats.summary;
  const perUnit = PER_UNIT[stats.bucket] ?? "dp.stats.unit.hour";
  const perRequests = REQUESTS_PER[stats.bucket] ?? "dp.stats.requestsPerHour";
  const peakUnit = t(perUnit);

  const metrics = [
    [t("dp.stats.requests"), countText(current.requests)],
    [t("dp.stats.errors"), countText(current.errors)],
    [t("dp.stats.retries"), countText(current.retries)],
    [t("dp.stats.ratelimit"), countText(current.ratelimit)],
    [t("dp.stats.avgDuration"), durationText(current.avg_duration_ms)],
    [t("dp.stats.returned"), countText(current.returned)],
    [t("dp.stats.bytes"), sizeText(current.bytes)],
    [t("dp.stats.peak"), `${countText(current.busiest)} ${peakUnit}`],
  ] as const;

  const counts = stats.buckets.map((bucket) => bucket.requests);
  const withTime = stats.bucket === "hour";
  const barsHeading =
    window === "custom" && custom
      ? `${bucketLabel(custom.from, false)} – ${bucketLabel(custom.to, false)}`
      : window === "week"
        ? t("dp.stats.daily")
        : t("dp.stats.hourly");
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
            showMonthDropdown
            showYearDropdown
            scrollableMonthYearDropdown
            yearDropdownItemNumber={100}
            customInput={
              <Button
                variant={window === "custom" ? "primary" : "secondary"}
                size="sm"
                className="sdl-stats-calendar"
                aria-label={t("dp.stats.customRange")}
                title={t("dp.stats.customRange")}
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
            {t("dp.stats.day")}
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
            {t("dp.stats.week")}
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
          <div className="sub-heading">{t(perRequests)}</div>
        </div>
        <div>
          <Bars counts={counts} from={from} to={to} />
        </div>
      </div>

      <div
        className="setting sdl-stats-details"
        onClick={() => setDetails((open) => !open)}
      >
        <div>
          <h3>{t("dp.stats.details")}</h3>
        </div>
        <Button
          className="minimal sdl-stats-caret"
          aria-expanded={details}
          aria-label={t("dp.stats.details")}
          onClick={(event: { stopPropagation(): void }) => {
            event.stopPropagation();
            setDetails((open) => !open);
          }}
        >
          <Icon icon={details ? faChevronUp : faChevronDown} />
        </Button>
      </div>

      {details ? (
        <div className="sdl-collapsible">
          <Table
            head={[
              t("dp.stats.source"),
              t("dp.stats.requests"),
              t("dp.stats.errors"),
              t("dp.stats.avgDuration"),
              t("dp.stats.returned"),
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
              t("dp.stats.op"),
              t("dp.stats.requests"),
              t("dp.stats.errors"),
              t("dp.stats.avgPerPage"),
              t("dp.stats.avgReturned"),
              t("dp.stats.avgDuration"),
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
              t("dp.stats.caller"),
              t("dp.stats.requests"),
              t("dp.stats.errors"),
              t("dp.stats.returned"),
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
      ) : null}

      <Setting heading={t("dp.db.requests")}>
        <Button
          variant="danger"
          disabled={clearing}
          onClick={() => setConfirmOpen(true)}
        >
          {t("dp.db.clear")}
        </Button>
      </Setting>

      {confirmOpen ? (
        <ConfirmDialog
          title={t("dp.db.requests")}
          busy={clearing}
          onConfirm={clearLog}
          onClose={() => setConfirmOpen(false)}
        />
      ) : null}
    </SettingSection>
  );
}
