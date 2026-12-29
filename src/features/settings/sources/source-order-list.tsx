/**
 * The source order list: one row per stash-box Stash is configured with.
 *
 * The row shape is Stash's own setting row (heading left, control right), and
 * the switch is the native `Form.Switch`. Dragging is SortableJS on the grip
 * only — it carries the desktop HTML5 drag and the touch fallback in one
 * implementation, so a phone can reorder the list too.
 *
 * The rows are drawn here, not by the settings page, because the drag has to
 * reorder them under its own control: SortableJS moves the DOM node and the
 * component then re-emits the list in the new order.
 */
import Sortable from "sortablejs";
import type { SourceCounts } from "@/api/subscriptions";
import {
  moveSource,
  savedSources,
  type SourceBox,
  type SourceEntry,
} from "@/config/source-order";
import { setSourcePick, sourcePick, useSourcePick } from "@/stores/source-pick";
import { boxNameForEndpoint } from "@/lib/box-name";
import { type EntityKind } from "@/features/entity/state/api";
import { entityStateListUrl } from "@/features/entity/links";
import { t } from "@/lib/i18n";
import {
  Badge,
  faTags,
  faUser,
  faVideo,
  FormSwitch,
  Icon,
  OverlayTrigger,
  Tooltip,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";

type StatusTone = "ok" | "unsupported" | "error" | "unknown";

/** The dot's tone: a verdict, a failed probe, or no verdict yet. */
function statusTone(status: string | undefined): StatusTone {
  return status === "ok" || status === "unsupported" || status === "error"
    ? status
    : "unknown";
}

/**
 * Stash's own Bootstrap hue per verdict. The unprobed tone has no entry: it
 * keeps the plugin's muted fill, which Bootstrap has no class for.
 */
const DOT_HUE: Record<StatusTone, string> = {
  ok: " bg-success",
  unsupported: " bg-danger",
  error: " bg-warning",
  unknown: "",
};

function dotClass(status: string | undefined): string {
  const tone = statusTone(status);
  return `sdl-source-dot sdl-source-dot-${tone}${DOT_HUE[tone]}`;
}

/** A source the page can actually read: only a successful probe counts. */
function usable(status: string | undefined): boolean {
  return status === "ok";
}

/** The source the order puts first, ignoring the ones the gate excludes. */
function firstUsableEndpoint(
  list: readonly SourceEntry[],
  boxes: readonly SourceBox[]
): string {
  for (const entry of list) {
    if (!entry.enabled) continue;
    const box = boxes.find(
      (candidate) => candidate.endpoint === entry.endpoint
    );
    if (box && usable(box.status)) return entry.endpoint;
  }
  return "";
}

/** The one-word state at the top of the tooltip. */
function statusLabel(box: SourceBox | undefined): string {
  const status = statusTone(box?.status);
  if (status === "ok") return t("sdl.settings.plugin.source.state.connected");
  if (status === "unsupported")
    return t("sdl.settings.plugin.source.state.unsupported");
  if (status === "error")
    return t("sdl.settings.plugin.source.state.probeError");
  return t("sdl.settings.plugin.source.state.unknown");
}

/** One `label: value` line, with the locale's own separator. */
function tipLine(label: string, value: string): string {
  return t("sdl.general.labelValue", { label, value });
}

/**
 * What the indicator says on hover: state, version/build when connected, and
 * the probe's own words when it did not connect.
 */
function statusTip(box: SourceBox | undefined): string {
  const status = statusTone(box?.status);
  const lines = [
    tipLine(t("sdl.settings.plugin.source.tip.status"), statusLabel(box)),
  ];
  if (status === "ok") {
    const version = String(box?.version ?? "").trim();
    const build = String(box?.build_type ?? "").trim();
    if (version) {
      lines.push(tipLine(t("sdl.settings.plugin.source.tip.version"), version));
    }
    if (build)
      lines.push(tipLine(t("sdl.settings.plugin.source.tip.build"), build));
  } else if (status === "unsupported" || status === "error") {
    const detail = String(box?.detail ?? "").trim();
    const short = detail.length > 200 ? detail.slice(0, 200) + "…" : detail;
    if (short) {
      lines.push(tipLine(t("sdl.settings.plugin.source.tip.reason"), short));
    }
  }
  return lines.join("\n");
}

/**
 * The rows to draw: the saved list reconciled with Stash's boxes.
 *
 * A box the capability probe rejected is forced off — its switch is disabled
 * too, so the row explains itself instead of inviting a click that cannot
 * work.
 */
function seedSources(
  value: unknown,
  boxes: readonly SourceBox[]
): SourceEntry[] {
  return savedSources({ sources: value }, boxes).map((entry) => {
    const box = boxes.find(
      (candidate) => candidate.endpoint === entry.endpoint
    );
    return box?.status === "unsupported" ? { ...entry, enabled: false } : entry;
  });
}

/**
 * One count pair: what is subscribed, then what is ignored, as "12 / 1".
 *
 * Both halves open Stash's own list for that kind, filtered to the thing the
 * number counts — this state on this source — so the page behind them agrees
 * with the number that opened it. That holds at zero too: an empty list still
 * answers "none here", which is the question the number was answering.
 */
function Count(props: {
  kind: EntityKind;
  endpoint: string;
  icon: unknown;
  subscribed: number;
  ignored: number;
  label: string;
  ignoredLabel: string;
}): unknown {
  return (
    <OverlayTrigger
      overlay={
        <Tooltip id={`sdl-source-count-${props.kind}-${props.endpoint}`}>
          {props.label} {props.subscribed} · {props.ignoredLabel}{" "}
          {props.ignored}
        </Tooltip>
      }
    >
      <span className="sdl-source-count text-muted">
        <Icon icon={props.icon} />
        <a
          className="sdl-source-count-sub"
          href={entityStateListUrl(props.kind, "subscribed", props.endpoint)}
          aria-label={props.label}
        >
          {props.subscribed}
        </a>
        <span className="sdl-source-count-sep" aria-hidden="true">
          /
        </span>
        <a
          className="sdl-source-count-ignored"
          href={entityStateListUrl(props.kind, "ignored", props.endpoint)}
          aria-label={props.ignoredLabel}
        >
          {props.ignored}
        </a>
      </span>
    </OverlayTrigger>
  );
}

export function SourceOrderList(props: {
  /** The boxes Stash has configured; the list is drawn from them. */
  boxes: readonly SourceBox[];
  /** The stored `sources` setting, as the plugin settings hold it. */
  value: unknown;
  onChange(next: SourceEntry[]): void;
  /** Subscribed entities per source, when the settings page has them. */
  counts?: Record<string, SourceCounts> | null;
  /** Ignored entities per source, counted the same way. */
  ignored?: Record<string, SourceCounts> | null;
  /** Sources with a re-check in flight. */
  busy?: ReadonlySet<string>;
  /** Ask the backend to re-probe one source now. */
  onRefreshSource?(endpoint: string): void;
}): unknown {
  const [list, setList] = React.useState<SourceEntry[]>(() =>
    seedSources(props.value, props.boxes)
  );
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  // The drag handler runs outside React's render, so it reads these instead
  // of the closure it was created with.
  const latest = React.useRef(list);
  const changed = React.useRef(props.onChange);
  latest.current = list;
  changed.current = props.onChange;
  const boxesRef = React.useRef(props.boxes);
  boxesRef.current = props.boxes;

  // Re-seed when the stored value or the configured boxes change; the drag
  // itself writes through `onChange`.
  React.useEffect(() => {
    setList(seedSources(props.value, props.boxes));
  }, [props.value, props.boxes]);

  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const sorter = Sortable.create(host, {
      handle: ".sdl-source-grip",
      animation: 150,
      ghostClass: "sdl-source-ghost",
      chosenClass: "sdl-source-chosen",
      onEnd(event) {
        const from = event.oldIndex;
        const to = event.newIndex;
        if (from === undefined || to === undefined || from === to) return;
        // The same commit the switch rows use: a drag that puts the browser's
        // pick first must drop it, or the next reorder lifts it again.
        commit(moveSource(latest.current, from, to));
      },
    });
    return () => sorter.destroy();
  }, []);

  // Which source the page uses without a browser pick, and which one this
  // browser has picked instead. Both are shown beside the name.
  const firstEnabled = firstUsableEndpoint(list, boxesRef.current);
  const anyBusy = (props.busy?.size ?? 0) > 0;
  const picked = useSourcePick((state) => state.endpoint);

  function commit(next: SourceEntry[]): void {
    setList(next);
    changed.current(next);
    // The pick only lifts a source over the first one. Once the new order
    // puts the picked source there, there is nothing left to override — and
    // keeping it would bring the source back on the next reorder.
    const first = firstUsableEndpoint(next, boxesRef.current);
    if (first && sourcePick() === first) setSourcePick("");
  }

  if (!list.length) {
    return (
      <div className="sdl-source-empty text-muted">
        {t("sdl.settings.plugin.source.empty")}
      </div>
    );
  }

  return (
    <div className="sdl-source-list" ref={hostRef}>
      {list.map((entry) => {
        const box = boxesRef.current.find(
          (candidate) => candidate.endpoint === entry.endpoint
        );
        const name = boxNameForEndpoint(entry.endpoint, box?.name);
        const unsupported = box?.status === "unsupported";
        const blocked = box?.status === "error";
        const busy = props.busy?.has(entry.endpoint) === true;
        const tip = statusTip(box);
        // Zero is an answer: a source with nothing subscribed still shows the
        // three counts, so the row reads the same whether the number is
        // missing from the answer or simply nothing is there.
        const countsFor = props.counts?.[entry.endpoint.toLowerCase()] ?? {
          performers: 0,
          studios: 0,
          tags: 0,
        };
        const ignoredFor = props.ignored?.[entry.endpoint.toLowerCase()] ?? {
          performers: 0,
          studios: 0,
          tags: 0,
        };
        return (
          <div
            className={
              "sdl-source-row" +
              (entry.enabled ? "" : " is-off") +
              (blocked ? " is-blocked" : "")
            }
            key={entry.endpoint}
            data-endpoint={entry.endpoint}
          >
            <span className="sdl-source-grip" aria-hidden="true">
              ⠿
            </span>
            <span className="sdl-source-who">
              <span className="sdl-source-line">
                <Tip label={tip} tooltipClassName="sdl-source-tip">
                  <button
                    type="button"
                    className={dotClass(box?.status)}
                    aria-label={tip}
                    data-busy={busy ? "1" : undefined}
                    disabled={busy || anyBusy}
                    onClick={() => props.onRefreshSource?.(entry.endpoint)}
                  />
                </Tip>
                <span className="sdl-source-name">{name}</span>
                {blocked ? (
                  <Badge pill variant="warning" className="sdl-source-badge">
                    {t("sdl.settings.plugin.source.state.unavailable")}
                  </Badge>
                ) : null}
                {entry.endpoint === firstEnabled ? (
                  <Badge pill variant="secondary" className="sdl-source-badge">
                    {t("sdl.settings.plugin.source.badge.default")}
                  </Badge>
                ) : null}
                {picked &&
                entry.endpoint === picked &&
                entry.endpoint !== firstEnabled ? (
                  <Badge pill variant="info" className="sdl-source-badge">
                    {t("sdl.settings.plugin.source.badge.browser")}
                  </Badge>
                ) : null}
              </span>
              <span className="sdl-source-endpoint text-muted">
                {entry.endpoint}
              </span>
            </span>
            <span className="sdl-source-counts">
              <Count
                kind="performer"
                endpoint={entry.endpoint}
                icon={faUser}
                subscribed={countsFor.performers}
                ignored={ignoredFor.performers}
                label={t("sdl.settings.plugin.count.subscribed", {
                  kind: t("native.performers"),
                })}
                ignoredLabel={t("sdl.settings.plugin.count.ignored", {
                  kind: t("native.performers"),
                })}
              />
              <Count
                kind="studio"
                endpoint={entry.endpoint}
                icon={faVideo}
                subscribed={countsFor.studios}
                ignored={ignoredFor.studios}
                label={t("sdl.settings.plugin.count.subscribed", {
                  kind: t("native.studios"),
                })}
                ignoredLabel={t("sdl.settings.plugin.count.ignored", {
                  kind: t("native.studios"),
                })}
              />
              <Count
                kind="tag"
                endpoint={entry.endpoint}
                icon={faTags}
                subscribed={countsFor.tags}
                ignored={ignoredFor.tags}
                label={t("sdl.settings.plugin.count.subscribed", {
                  kind: t("native.tags"),
                })}
                ignoredLabel={t("sdl.settings.plugin.count.ignored", {
                  kind: t("native.tags"),
                })}
              />
            </span>
            <FormSwitch
              id={`sdl-source-${entry.endpoint}`}
              checked={entry.enabled}
              disabled={unsupported}
              onChange={() =>
                commit(
                  latest.current.map((candidate) =>
                    candidate.endpoint === entry.endpoint
                      ? { ...candidate, enabled: !candidate.enabled }
                      : candidate
                  )
                )
              }
            />
          </div>
        );
      })}
    </div>
  );
}
