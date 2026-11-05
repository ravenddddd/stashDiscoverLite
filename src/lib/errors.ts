/**
 * Failure classification for stash-box requests.
 *
 * A request can fail in ways that need different words in the UI — a rate
 * limited source will recover, a wrong API key will not — so the failure
 * carries a kind, and the kind picks the label. The kinds are also what the
 * retry loop keys off: only `ratelimit` is retried.
 */

export type BoxErrorKind =
  | "timeout"
  | "network"
  | "auth"
  | "ratelimit"
  | "blocked"
  | "graphql"
  | "parse"
  | "unknown";

export interface SdrError extends Error {
  sdrKind: BoxErrorKind;
  /** Set on `ratelimit`: how long the source asked us to wait. */
  retryAfterMs?: number;
  /** Set when the failure was an HTTP status; 404 means "not here", not "broken". */
  status?: number;
}

const BOX_ERR_TEXT: Record<BoxErrorKind, [zh: string, en: string]> = {
  timeout: ["请求超时", "Timed out"],
  network: ["无法连接", "Unreachable"],
  auth: ["鉴权失败", "Auth failed"],
  ratelimit: ["源正在限流", "Rate limited"],
  blocked: ["请求被拒绝", "Rejected"],
  graphql: ["接口报错", "API error"],
  parse: ["响应异常", "Bad response"],
  unknown: ["未知错误", "Unknown error"],
};

export function sdrError(kind: BoxErrorKind, message?: string): SdrError {
  const error = new Error(message ?? "") as SdrError;
  error.sdrKind = kind;
  return error;
}

export function boxErrText(kind: string, zh: boolean): string {
  const pair = BOX_ERR_TEXT[kind as BoxErrorKind] ?? BOX_ERR_TEXT.unknown;
  return zh ? pair[0] : pair[1];
}
