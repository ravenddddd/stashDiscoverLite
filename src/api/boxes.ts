import { type StashBox, boxKey } from "@/config/boxes";
import { type SdrError, sdrError } from "@/lib/errors";
import { BOX_SCENE_FIELDS } from "./box-fields";
import type { BoxPerformerPage, BoxScene, BoxScenePage } from "./box-types";
import {
  BOX_MAX_RETRIES,
  BOX_RETRY_BUDGET,
  BOX_TIMEOUT_MS,
  boxGateTake,
  boxHostOf,
  boxPenalize,
  createRateLimiter,
  parseRetryAfter,
  retryWaitFor,
  sleepMs,
} from "@/lib/http";

/**
 * The standing box limit: three in flight, 300 ms apart. Shared by every
 * caller — the tab, the modal's profile lookup and the follow poller each
 * import this same instance.
 */
export const boxRateLimiter = createRateLimiter(3, 300);

/**
 * A GraphQL request to a stash-box, with the failure handling a shared public
 * instance needs.
 *
 * Every call is bounded by a timeout, because a hung box must not leave the
 * tab spinning. A 429 is retried, but only a 429: a timeout has already spent
 * its budget and a second attempt would push a reverse proxy into its own
 * timeout. Failures are classified so the UI can say which kind happened.
 */
export interface BoxGQLContext {
  attempt: number;
  deadline: number;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: unknown[];
}

export async function callBoxGQL<T = unknown>(
  endpoint: string,
  apiKey: string,
  query: string,
  variables?: Record<string, unknown>,
  timeoutMs?: number,
  context?: BoxGQLContext
): Promise<T> {
  const ctx: BoxGQLContext = context ?? {
    attempt: 0,
    deadline: Date.now() + BOX_RETRY_BUDGET,
  };

  const payload: Record<string, unknown> = { query };
  if (variables) payload.variables = variables;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) headers.ApiKey = apiKey;

  /** One attempt: wait the gate, request, classify the outcome. */
  async function once(): Promise<T> {
    const wait = boxGateTake(endpoint);
    if (wait > 0) await sleepMs(wait);

    const controller =
      typeof AbortController === "undefined" ? null : new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller?.abort();
    }, timeoutMs || BOX_TIMEOUT_MS);

    try {
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
          redirect: "error",
          signal: controller ? controller.signal : undefined,
        });
      } catch (error) {
        const failure = error as Error | undefined;
        if (timedOut || failure?.name === "AbortError") {
          throw sdrError("timeout", "timeout");
        }
        throw sdrError("network", failure?.message || "network error");
      }

      if (!response.ok) {
        if (response.status === 429) {
          // The body is usually Cloudflare's HTML, so it never reaches json().
          boxPenalize(endpoint);
          const error = sdrError("ratelimit", "HTTP 429");
          error.retryAfterMs =
            parseRetryAfter(response.headers?.get?.("Retry-After")) ??
            undefined;
          throw error;
        }
        const kind =
          response.status === 401 || response.status === 403
            ? "auth"
            : "blocked";
        throw sdrError(kind, `HTTP ${response.status}`);
      }

      let body: GraphQLResponse<T>;
      try {
        body = (await response.json()) as GraphQLResponse<T>;
      } catch (error) {
        const failure = error as Error | undefined;
        if (timedOut || failure?.name === "AbortError") {
          throw sdrError("timeout", "timeout");
        }
        throw sdrError("parse", "non-JSON response");
      }

      if (body?.errors) throw sdrError("graphql", JSON.stringify(body.errors));
      return body.data as T;
    } catch (error) {
      if ((error as Partial<SdrError>)?.sdrKind) throw error;
      throw sdrError("unknown", (error as Error)?.message || String(error));
    } finally {
      clearTimeout(timer);
    }
  }

  // Only a rate limit comes back here; see retryWaitFor for why.
  for (;;) {
    try {
      return await once();
    } catch (error) {
      const wait = retryWaitFor(error, ctx);
      if (wait === null) {
        const failure = error as Partial<SdrError>;
        // Say how many attempts were spent, so "still failing" is distinguishable
        // from "failed once".
        if (failure.sdrKind === "ratelimit" && ctx.attempt > 0) {
          failure.message = `${failure.message || "HTTP 429"}, retried ${ctx.attempt}x`;
        }
        throw error;
      }
      ctx.attempt++;
      console.warn(
        `[sdr] 429 ${boxHostOf(endpoint)} retry ${ctx.attempt}/${BOX_MAX_RETRIES} in ${wait}ms`
      );
      await sleepMs(wait);
    }
  }
}

/**
 * A stash-box scene list, as the plugin's pages read it.
 *
 * Every configured source speaks stash-box GraphQL; this is the only protocol.
 */
export async function callBoxSceneList(
  box: StashBox,
  input: Record<string, unknown>,
  timeoutMs?: number
): Promise<BoxScenePage | null> {
  const data = await callBoxGQL<{ queryScenes?: BoxScenePage }>(
    box.endpoint,
    boxKey(box),
    `query($input:SceneQueryInput!){queryScenes(input:$input){count scenes{${BOX_SCENE_FIELDS}}}}`,
    { input },
    timeoutMs
  );
  return data?.queryScenes ?? null;
}

/** One scene, for the modal's refresh button. */
export async function callBoxSceneDetail(
  box: StashBox,
  sceneId: string
): Promise<BoxScene | null> {
  const data = await callBoxGQL<{ findScene?: BoxScene | null }>(
    box.endpoint,
    boxKey(box),
    `query($id:ID!){findScene(id:$id){${BOX_SCENE_FIELDS}}}`,
    { id: sceneId }
  );
  return data?.findScene ?? null;
}

/** A stash-box performer list; used by the discover page's lookup. */
export async function callBoxPerformerList(
  box: StashBox,
  input: Record<string, unknown>,
  timeoutMs?: number
): Promise<BoxPerformerPage | null> {
  const data = await callBoxGQL<{ queryPerformers?: BoxPerformerPage }>(
    box.endpoint,
    boxKey(box),
    "query($input:PerformerQueryInput!){queryPerformers(input:$input){count performers{id name gender birth_date images{url} scene_count}}}",
    { input },
    timeoutMs
  );
  return data?.queryPerformers ?? null;
}
