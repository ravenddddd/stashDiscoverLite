// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The source request statistics: one card under the sync panel.
 *
 * `stats.box` answers with the request log's aggregates (store/requests.py),
 * so this is a plain read — opening the settings page never talks to a
 * source. The numbers are the log's, not a sample: every HTTP attempt,
 * retries included, is one row.
 */
import { readRequestStats, type RequestStats } from "@/api/stats";
import { getStashBoxes } from "@/config/boxes";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import { Button, Spinner, Table } from "@/native/stash";
import { React } from "@/ui/react";
import { SettingSection } from "../ui/setting-section";
import { countText, sizeText, Stat } from "../ui/stat-tile";

const HOUR = 60 * 60 * 1000;

function duration(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value >= 1000) return `${(value / 1000).toFixed(1)} s`;
  return `${Math.round(value)} ms`;
}

function hourLabel(at: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

function timeLabel(at: number): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

function Column(props: { children?: unknown }): unknown {
  return <th>{props.children}</th>;
}

function Cell(props: { children?: unknown }): unknown {
  return <td>{props.children}</td>;
}

export function RequestStatsSection(): unknown {
  const [stats, setStats] = React.useState<RequestStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [names, setNames] = React.useState<Record<string, string>>({});
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    setLoading(true);
    readRequestStats()
      .then((value) => {
        if (live) setStats(value);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [tick]);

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

  const nameOf = (endpoint: string): string =>
    names[endpoint] || boxNameForEndpoint(endpoint);

  const refresh = (): void => setTick((value) => value + 1);

  if (!stats) {
    return (
      <SettingSection heading={t("dp.stats.heading")} sub={t("dp.stats.hint")}>
        <div className="sdr-stats-empty">
          {loading ? (
            <Spinner animation="border" size="sm" />
          ) : (
            t("dp.stats.unavailable")
          )}
        </div>
      </SettingSection>
    );
  }

  const { summary, by_endpoint, by_op, by_caller, page_sizes } = stats;
  const day = summary.day;
  const week = summary.week;
  const total = day.requests + week.requests;

  // The hour buckets, aligned to the clock, so the bars start where "now"
  // is regardless of when the read answered.
  const nowHour = Math.floor(Date.now() / HOUR) * HOUR;
  const hours = Array.from(
    { length: 24 },
    (_unused, index) => nowHour - (23 - index) * HOUR
  );
  const perHour = new Map<number, number>();
  for (const row of stats.hourly) {
    perHour.set(row.hour, (perHour.get(row.hour) ?? 0) + row.requests);
  }
  const peak = Math.max(1, ...hours.map((hour) => perHour.get(hour) ?? 0));

  return (
    <SettingSection heading={t("dp.stats.heading")} sub={t("dp.stats.hint")}>
      <div className="sdr-stats">
        <div className="sdr-stats-head">
          <div className="sdr-stats-grid">
            <Stat
              label={t("dp.stats.dayRequests")}
              value={countText(day.requests)}
            />
            <Stat label={t("dp.stats.errors")} value={countText(day.errors)} />
            <Stat
              label={t("dp.stats.retries")}
              value={`${countText(day.retries)} · ${countText(day.ratelimit)}`}
            />
            <Stat
              label={t("dp.stats.avgDuration")}
              value={duration(day.avg_duration_ms)}
            />
            <Stat
              label={t("dp.stats.returned")}
              value={countText(day.returned)}
            />
            <Stat label={t("dp.stats.bytes")} value={sizeText(day.bytes)} />
            <Stat
              label={t("dp.stats.busiest")}
              value={countText(summary.busiest_minute)}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={refresh}
            disabled={loading}
          >
            {t("dp.stats.refresh")}
          </Button>
        </div>

        {total === 0 ? (
          <div className="sdr-stats-empty">{t("dp.stats.empty")}</div>
        ) : (
          <>
            <div className="sdr-stats-block">
              <h3>{t("dp.stats.week")}</h3>
              <div className="sdr-stats-grid">
                <Stat
                  label={t("dp.stats.requests")}
                  value={countText(week.requests)}
                />
                <Stat
                  label={t("dp.stats.errors")}
                  value={countText(week.errors)}
                />
                <Stat
                  label={t("dp.stats.returned")}
                  value={countText(week.returned)}
                />
                <Stat
                  label={t("dp.stats.bytes")}
                  value={sizeText(week.bytes)}
                />
              </div>
            </div>

            <div className="sdr-stats-block">
              <h3>{t("dp.stats.byEndpoint")}</h3>
              <Table size="sm" className="sdr-stats-table">
                <thead>
                  <tr>
                    <Column>{t("dp.stats.source")}</Column>
                    <Column>24h</Column>
                    <Column>7d</Column>
                    <Column>{t("dp.stats.errors")}</Column>
                    <Column>{t("dp.stats.avgDuration")}</Column>
                    <Column>{t("dp.stats.returned")}</Column>
                  </tr>
                </thead>
                <tbody>
                  {by_endpoint.map((row) => (
                    <tr key={row.endpoint}>
                      <Cell>{nameOf(row.endpoint)}</Cell>
                      <Cell>{countText(row.day)}</Cell>
                      <Cell>{countText(row.week)}</Cell>
                      <Cell>{countText(row.errors)}</Cell>
                      <Cell>{duration(row.avg_duration_ms)}</Cell>
                      <Cell>{countText(row.returned)}</Cell>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>

            <div className="sdr-stats-block">
              <h3>{t("dp.stats.byOp")}</h3>
              <Table size="sm" className="sdr-stats-table">
                <thead>
                  <tr>
                    <Column>{t("dp.stats.op")}</Column>
                    <Column>{t("dp.stats.requests")}</Column>
                    <Column>{t("dp.stats.errors")}</Column>
                    <Column>{t("dp.stats.avgPerPage")}</Column>
                    <Column>{t("dp.stats.avgReturned")}</Column>
                    <Column>{t("dp.stats.avgDuration")}</Column>
                  </tr>
                </thead>
                <tbody>
                  {by_op.map((row) => (
                    <tr key={row.op}>
                      <Cell>{row.op || "—"}</Cell>
                      <Cell>{countText(row.requests)}</Cell>
                      <Cell>{countText(row.errors)}</Cell>
                      <Cell>
                        {row.avg_per_page === null
                          ? "—"
                          : String(row.avg_per_page)}
                      </Cell>
                      <Cell>
                        {row.avg_returned === null
                          ? "—"
                          : String(row.avg_returned)}
                      </Cell>
                      <Cell>{duration(row.avg_duration_ms)}</Cell>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>

            {by_caller.length ? (
              <div className="sdr-stats-block">
                <h3>{t("dp.stats.byCaller")}</h3>
                <Table size="sm" className="sdr-stats-table">
                  <thead>
                    <tr>
                      <Column>{t("dp.stats.caller")}</Column>
                      <Column>{t("dp.stats.requests")}</Column>
                      <Column>{t("dp.stats.errors")}</Column>
                      <Column>{t("dp.stats.returned")}</Column>
                    </tr>
                  </thead>
                  <tbody>
                    {by_caller.map((row) => (
                      <tr key={row.caller}>
                        <Cell>{row.caller || "—"}</Cell>
                        <Cell>{countText(row.requests)}</Cell>
                        <Cell>{countText(row.errors)}</Cell>
                        <Cell>{countText(row.returned)}</Cell>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            ) : null}

            {page_sizes.length ? (
              <div className="sdr-stats-block">
                <h3>{t("dp.stats.pageSizes")}</h3>
                <div className="sdr-stats-pages">
                  {page_sizes.map((row) => (
                    <span key={row.per_page}>
                      <b>{row.per_page}</b> × {countText(row.requests)}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="sdr-stats-block">
              <h3>{t("dp.stats.hourly")}</h3>
              <div className="sdr-stats-bars">
                {hours.map((hour) => {
                  const value = perHour.get(hour) ?? 0;
                  return (
                    <span
                      key={hour}
                      className="sdr-stats-bar"
                      style={{
                        height: `${Math.max(2, Math.round((value / peak) * 100))}%`,
                      }}
                      title={`${hourLabel(hour)} · ${countText(value)}`}
                    />
                  );
                })}
              </div>
              <div className="sdr-stats-hours">
                <span>{hourLabel(hours[0] ?? nowHour)}</span>
                <span>{t("dp.stats.now")}</span>
              </div>
            </div>

            {stats.failures.length ? (
              <div className="sdr-stats-block">
                <h3>{t("dp.stats.failures")}</h3>
                <div className="sdr-stats-failures">
                  {stats.failures.map((row) => (
                    <div
                      className="sdr-stats-failure"
                      key={`${row.at}-${row.op}-${row.status}`}
                    >
                      <span>{timeLabel(row.at)}</span>
                      <span>{nameOf(row.endpoint)}</span>
                      <span>{row.op || "—"}</span>
                      <span>
                        {row.status ? `HTTP ${row.status}` : row.outcome}
                      </span>
                      <span className="sdr-stats-failure-text">
                        {row.error || row.outcome}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </SettingSection>
  );
}
