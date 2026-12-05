// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * One integration's self-check, drawn as a badge beside its switch.
 *
 * The reader cannot tell a wrong URL or a stale credential from a working
 * setup until a search or a push fails, so each switch row checks itself: one
 * request from the Stash host, debounced, cached for a minute, said in a
 * badge. The badge is not drawn while the integration is off (the switch
 * already says that), and the check never blocks the page — the row says
 * "checking" until the answer lands.
 *
 * The cache is keyed by the values, so saving the same settings twice does not
 * spend a second request; a request already in flight for those values is
 * shared, and an answer for older values never overwrites a newer one.
 */
import {
  pluginErrorMessage,
  serverText,
  type ServerText,
} from "@/api/plugin-op";
import { t } from "@/lib/i18n";
import { Badge, Button } from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { discoverBridge } from "@/stores/discover-bridge";

export interface ConnectionResult {
  state: "ok" | "fail";
  detail?: ServerText;
  hint?: ServerText;
  /** qBittorrent's version, when the check read one. */
  version?: string;
}

const TTL_MS = 60_000;
const DEBOUNCE_MS = 800;

interface Entry extends ConnectionResult {
  at: number;
}

const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<ConnectionResult>>();
/**
 * Keys whose failure has already been toasted this page session: the check
 * runs on every settings visit, and one toast per distinct configuration is
 * enough — a second visit with the same broken values stays quiet.
 */
const toasted = new Set<string>();

/** Tests use it to keep cases independent. */
export function resetConnectionStatusCache(): void {
  cache.clear();
  inflight.clear();
  toasted.clear();
}

function cached(key: string): ConnectionResult | null {
  const hit = cache.get(key);
  return hit && Date.now() - hit.at < TTL_MS ? hit : null;
}

function ask(
  key: string,
  check: () => Promise<ConnectionResult>
): Promise<ConnectionResult> {
  const pending = inflight.get(key);
  if (pending) return pending;
  const promise = check()
    .then((result) => {
      cache.set(key, { ...result, at: Date.now() });
      return result;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, promise);
  return promise;
}

type Phase = "checking" | "ok" | "fail" | "paused";

/**
 * One failure, said out loud once per configuration and page session.
 *
 * A manual test always says it: the reader asked, and the earlier automatic
 * one may already have spent the session's toast.
 */
function toastFailure(
  name: string,
  key: string,
  result: ConnectionResult,
  force = false
): void {
  if (result.state !== "fail") return;
  if (!force && toasted.has(key)) return;
  toasted.add(key);
  const reason =
    [serverText(result.detail), serverText(result.hint)]
      .filter(Boolean)
      .join(" · ") || "";
  try {
    discoverBridge().toast?.(
      t("sdl.settings.integrations.general.check.failedToast", {
        name,
        message: reason,
      }),
      { variant: "danger" }
    );
  } catch {
    /* a page without the toast bridge keeps the badge */
  }
}

export function ConnectionStatus(props: {
  /** The integration's display name, as the toast and the version tip use it. */
  name: string;
  /** The integration switch, after its "configured means on" fallback. */
  enabled: boolean;
  /** Enough values to ask at all; when false, the failure shows at once. */
  ready: boolean;
  /** What the failure says when `ready` is false (a missing-field message). */
  missingDetail?: ServerText;
  /** The values, joined: a new key is a new question. */
  cacheKey: string;
  check(): Promise<ConnectionResult>;
  labels: { checking: string; ok: string; fail: string };
  /**
   * Run the check on mount. False is the manual-reset breaker's paused state:
   * only the button (and a cached answer) speaks until the reader tests.
   */
  auto?: boolean;
  /** The manual test's label; when set, the row draws the button. */
  manualLabel?: string;
  /** The badge's word while automatic checks wait for a manual test. */
  pausedLabel?: string;
  /** Draw the paused state as a failure (a row without its own test button). */
  failWhenPaused?: boolean;
  /** Every answer, and whether the reader asked for it. */
  onResult?(result: ConnectionResult, manual: boolean): void;
  className?: string;
}): unknown {
  const [phase, setPhase] = React.useState<Phase>("paused");
  const [result, setResult] = React.useState<ConnectionResult | null>(null);
  const auto = props.auto !== false;
  // The callbacks change every render; the effect must not re-run for that.
  const checkRef = React.useRef(props.check);
  checkRef.current = props.check;
  const missingRef = React.useRef(props.missingDetail);
  missingRef.current = props.missingDetail;
  const onResultRef = React.useRef(props.onResult);
  onResultRef.current = props.onResult;
  // A manual result owns the badge from the moment the reader asks: an
  // automatic request that started earlier must not land on top of it.
  const seq = React.useRef(0);
  const manualSeq = React.useRef(0);
  // The configuration a manual success already answered; the automatic check
  // arms on that result and must not spend a second login for the same values.
  const manualOk = React.useRef("");

  React.useEffect(() => {
    if (!props.enabled) return;
    if (!props.ready) {
      const missing: ConnectionResult = {
        state: "fail",
        detail: missingRef.current,
      };
      setResult(missing);
      setPhase("fail");
      return;
    }
    if (manualOk.current === props.cacheKey) return;
    const hit = cached(props.cacheKey);
    if (hit) {
      setResult(hit);
      setPhase(hit.state);
      return;
    }
    if (!auto) {
      setPhase("paused");
      return;
    }
    setPhase("checking");
    const mySeq = ++seq.current;
    let alive = true;
    const timer = setTimeout(() => {
      void ask(props.cacheKey, () => checkRef.current())
        .then((answer) => {
          if (!alive || mySeq < manualSeq.current) return;
          setResult(answer);
          setPhase(answer.state);
          toastFailure(props.name, props.cacheKey, answer);
          onResultRef.current?.(answer, false);
        })
        .catch((error: unknown) => {
          if (!alive || mySeq < manualSeq.current) return;
          const failure: ConnectionResult = {
            state: "fail",
            detail: pluginErrorMessage(error),
          };
          setResult(failure);
          setPhase("fail");
          toastFailure(props.name, props.cacheKey, failure);
          onResultRef.current?.(failure, false);
        });
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [props.enabled, props.ready, props.cacheKey, auto]);

  const testNow = (): void => {
    if (!props.enabled || phase === "checking") return;
    const mySeq = ++seq.current;
    manualSeq.current = mySeq;
    if (!props.ready) {
      const missing: ConnectionResult = {
        state: "fail",
        detail: missingRef.current,
      };
      setResult(missing);
      setPhase("fail");
      return;
    }
    setPhase("checking");
    // A unique key skips the 60-second cache: the reader asked to ask again.
    const key = `${props.cacheKey}\n#manual${mySeq}`;
    void ask(key, () => checkRef.current())
      .then((answer) => {
        if (mySeq !== manualSeq.current) return;
        if (answer.state === "ok") manualOk.current = props.cacheKey;
        else manualOk.current = "";
        setResult(answer);
        setPhase(answer.state);
        toastFailure(props.name, props.cacheKey, answer, true);
        onResultRef.current?.(answer, true);
      })
      .catch((error: unknown) => {
        if (mySeq !== manualSeq.current) return;
        manualOk.current = "";
        const failure: ConnectionResult = {
          state: "fail",
          detail: pluginErrorMessage(error),
        };
        setResult(failure);
        setPhase("fail");
        toastFailure(props.name, props.cacheKey, failure, true);
        onResultRef.current?.(failure, true);
      });
  };

  if (!props.enabled) return null;

  const paused = phase === "paused" && props.failWhenPaused !== true;
  const label =
    phase === "checking"
      ? props.labels.checking
      : phase === "ok"
        ? props.labels.ok
        : paused
          ? (props.pausedLabel ?? t("sdl.settings.general.check.paused"))
          : props.labels.fail;
  const variant =
    phase === "ok"
      ? "success"
      : phase === "fail" || (phase === "paused" && !paused)
        ? "danger"
        : "secondary";
  const details = result
    ? [serverText(result.detail), serverText(result.hint)]
        .filter(Boolean)
        .join(" · ")
    : "";
  // A success reads as "版本：qBittorrent 5.3.0", the same shape the Whisparr
  // badge uses; it does not fall back to the check's host/title sentence. A
  // failure still says why.
  const title =
    result?.state === "ok"
      ? result.version
        ? t("sdl.settings.integrations.general.versionTip", {
            name: props.name,
            version: result.version,
          })
        : undefined
      : details || undefined;

  return (
    <>
      <Tip label={title}>
        <Badge
          variant={variant}
          className={props.className ?? "sdl-dp-connection-state"}
        >
          {label}
        </Badge>
      </Tip>
      {props.manualLabel ? (
        <Button
          variant="secondary"
          className="minimal sdl-dp-check-now"
          disabled={phase === "checking"}
          onClick={testNow}
        >
          {props.manualLabel}
        </Button>
      ) : null}
    </>
  );
}
