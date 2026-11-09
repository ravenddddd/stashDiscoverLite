// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The Jackett switch row's own connection check.
 *
 * Jackett is the one integration the reader cannot verify by looking at the
 * page: a wrong URL or a stale key looks exactly like a working setup until a
 * search fails. The row therefore checks itself — one `t=caps` request from
 * the Stash host, debounced, cached for a minute, and said in a badge: usable,
 * or not. The badge is not drawn while the integration is off (the switch
 * already says that).
 *
 * The check never blocks the page: the request runs in the background and the
 * row says "checking" until the answer lands. The cache is keyed by the
 * values, so saving the same settings twice does not spend a second request.
 */
import { jackettCheck, type JackettCheck } from "@/api/jackett";
import { pluginErrorMessage, serverText } from "@/api/plugin-op";
import { t } from "@/lib/i18n";
import { Badge } from "@/native/stash";
import { React } from "@/ui/react";

const TTL_MS = 60_000;
const DEBOUNCE_MS = 800;

interface Entry extends JackettCheck {
  at: number;
}

const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<JackettCheck>>();

/** Tests use it to keep cases independent. */
export function resetJackettStatusCache(): void {
  cache.clear();
  inflight.clear();
}

function keyOf(url: string, apiKey: string): string {
  return `${url}\n${apiKey}`;
}

function cached(url: string, apiKey: string): JackettCheck | null {
  const hit = cache.get(keyOf(url, apiKey));
  return hit && Date.now() - hit.at < TTL_MS ? hit : null;
}

function check(url: string, apiKey: string): Promise<JackettCheck> {
  const id = keyOf(url, apiKey);
  const pending = inflight.get(id);
  if (pending) return pending;
  const promise = jackettCheck({ url, key: apiKey })
    .then((result) => {
      cache.set(id, { ...result, at: Date.now() });
      return result;
    })
    .finally(() => {
      inflight.delete(id);
    });
  inflight.set(id, promise);
  return promise;
}

type Phase = "checking" | "ok" | "fail";

export function JackettStatus(props: {
  url: string;
  apiKey: string;
  /** The integration switch, after its "configured means on" fallback. */
  on: boolean;
}): unknown {
  const [phase, setPhase] = React.useState<Phase>("checking");
  const [result, setResult] = React.useState<JackettCheck | null>(null);

  React.useEffect(() => {
    if (!props.on) return;
    // Nothing to ask over the network: the op would answer the same failure.
    if (!props.url.trim() || !props.apiKey.trim()) {
      setResult({ state: "fail", detail: { code: "jackett.missing" } });
      setPhase("fail");
      return;
    }
    const hit = cached(props.url, props.apiKey);
    if (hit) {
      setResult(hit);
      setPhase(hit.state);
      return;
    }
    setPhase("checking");
    let alive = true;
    const timer = setTimeout(() => {
      void check(props.url, props.apiKey)
        .then((answer) => {
          if (!alive) return;
          setResult(answer);
          setPhase(answer.state === "ok" ? "ok" : "fail");
        })
        .catch((error: unknown) => {
          if (!alive) return;
          setResult({ state: "fail", detail: pluginErrorMessage(error) });
          setPhase("fail");
        });
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [props.on, props.url, props.apiKey]);

  if (!props.on) return null;

  const label =
    phase === "checking"
      ? t("dp.settings.jackettChecking")
      : phase === "ok"
        ? t("dp.settings.jackettOk")
        : t("dp.settings.jackettFail");
  const variant =
    phase === "ok" ? "success" : phase === "fail" ? "danger" : "secondary";
  const title = result
    ? [serverText(result.detail), serverText(result.hint)]
        .filter(Boolean)
        .join(" · ") || undefined
    : undefined;

  return (
    <Badge variant={variant} className="sdr-dp-jackett-state" title={title}>
      {label}
    </Badge>
  );
}
