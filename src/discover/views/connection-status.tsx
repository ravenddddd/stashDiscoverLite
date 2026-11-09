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
import { Badge } from "@/native/stash";
import { React } from "@/ui/react";
import { pageActions } from "../context";

export interface ConnectionResult {
  state: "ok" | "fail";
  detail?: ServerText;
  hint?: ServerText;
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

type Phase = "checking" | "ok" | "fail";

/** One failure, said out loud once per configuration and page session. */
function toastFailure(
  name: string,
  key: string,
  result: ConnectionResult
): void {
  if (result.state !== "fail") return;
  if (toasted.has(key)) return;
  toasted.add(key);
  const reason =
    [serverText(result.detail), serverText(result.hint)]
      .filter(Boolean)
      .join(" · ") || "";
  try {
    pageActions().toast?.(
      t("dp.settings.checkFailedToast", { name, message: reason }),
      { variant: "danger" }
    );
  } catch {
    /* a page without the toast bridge keeps the badge */
  }
}

export function ConnectionStatus(props: {
  /** The integration's display name, as the toast names it. */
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
  className?: string;
}): unknown {
  const [phase, setPhase] = React.useState<Phase>("checking");
  const [result, setResult] = React.useState<ConnectionResult | null>(null);
  // The callbacks change every render; the effect must not re-run for that.
  const checkRef = React.useRef(props.check);
  checkRef.current = props.check;
  const missingRef = React.useRef(props.missingDetail);
  missingRef.current = props.missingDetail;

  React.useEffect(() => {
    if (!props.enabled) return;
    if (!props.ready) {
      const missing: ConnectionResult = {
        state: "fail",
        detail: missingRef.current,
      };
      setResult(missing);
      setPhase("fail");
      toastFailure(props.name, props.cacheKey, missing);
      return;
    }
    const hit = cached(props.cacheKey);
    if (hit) {
      setResult(hit);
      setPhase(hit.state);
      return;
    }
    setPhase("checking");
    let alive = true;
    const timer = setTimeout(() => {
      void ask(props.cacheKey, () => checkRef.current())
        .then((answer) => {
          if (!alive) return;
          setResult(answer);
          setPhase(answer.state);
          toastFailure(props.name, props.cacheKey, answer);
        })
        .catch((error: unknown) => {
          if (!alive) return;
          const failure: ConnectionResult = {
            state: "fail",
            detail: pluginErrorMessage(error),
          };
          setResult(failure);
          setPhase("fail");
          toastFailure(props.name, props.cacheKey, failure);
        });
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [props.enabled, props.ready, props.cacheKey]);

  if (!props.enabled) return null;

  const label =
    phase === "checking"
      ? props.labels.checking
      : phase === "ok"
        ? props.labels.ok
        : props.labels.fail;
  const variant =
    phase === "ok" ? "success" : phase === "fail" ? "danger" : "secondary";
  const title = result
    ? [serverText(result.detail), serverText(result.hint)]
        .filter(Boolean)
        .join(" · ") || undefined
    : undefined;

  return (
    <Badge
      variant={variant}
      className={props.className ?? "sdr-dp-connection-state"}
      title={title}
    >
      {label}
    </Badge>
  );
}
