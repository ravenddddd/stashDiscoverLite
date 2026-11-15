import { PLUGIN_ID } from "@/constants";
import { t } from "@/lib/i18n";
import { callGQL } from "./stash";

/**
 * One `runPluginOperation` call, the channel the Python half answers on.
 *
 * The value is whatever the backend printed as `{"output": ...}`. Errors come
 * back as a rejected GraphQL call; callers decide whether that means "the
 * feature is unavailable" (as with the store) or "show this to the user".
 */
export async function runPluginOp<T = unknown>(
  args: Record<string, unknown>
): Promise<T> {
  const data = await callGQL<{ runPluginOperation: T }>(
    "mutation($id:ID!,$a:Map!){runPluginOperation(plugin_id:$id,args:$a)}",
    { id: PLUGIN_ID, a: args }
  );
  return data?.runPluginOperation as T;
}

/** A message the backend sends instead of a sentence: `{"code", "params"}`. */
export interface ServerMessage {
  code: string;
  params?: Record<string, string | number>;
}

/** A diagnostics field: a message, several parts, or a third-party body. */
export type ServerText = string | ServerMessage | ServerMessage[];

/**
 * A backend message in the UI language.
 *
 * The backend holds no text; every sentence lives in the catalogs under
 * `server.<code>`. A string is data (a response body) and is shown as-is; so
 * is a code the catalog does not know, rather than rendering an empty row.
 */
export function serverText(value: ServerText | null | undefined): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(serverText).join(" · ");
  const text = t(`server.${value.code}`, value.params);
  return text === `server.${value.code}` ? value.code : text;
}

/** The error's message when it is one of ours, else null. */
function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as ServerMessage).code === "string"
    ) {
      return parsed as ServerMessage;
    }
  } catch {
    // Not our JSON: the message was already a sentence.
  }
  return null;
}

/** The first sentence of a failed op, before any catalog lookup. */
function errorText(error: unknown): string {
  const raw = String(
    (error as { message?: unknown } | null)?.message ?? error ?? ""
  );
  try {
    const parsed = JSON.parse(raw) as Array<{ message?: string }> | unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length &&
      typeof parsed[0]?.message === "string"
    ) {
      return parsed[0].message;
    }
  } catch {
    // Not JSON: the message was already a sentence.
  }
  return raw;
}

/** The backend's message from a failed op, before it is turned into words. */
function pluginServerMessage(error: unknown): ServerMessage | null {
  return parseServerMessage(errorText(error));
}

/**
 * The code of a failed plugin op, when the failure carries one.
 *
 * Callers use it to tell classes of failure apart (a Jackett that cannot be
 * reached, say) before deciding what to show.
 */
export function pluginErrorCode(error: unknown): string | null {
  return pluginServerMessage(error)?.code ?? null;
}

/**
 * Whether the failure is Stash being unable to start a Python interpreter.
 *
 * Stash logs the resolver's own error and then runs the manifest's `python`
 * anyway, so what reaches the page is usually the shell's "executable file not
 * found"; the resolver's spelling is accepted too, in case that changes.
 */
export function isMissingPython(error: unknown): boolean {
  const message = errorText(error);
  return (
    /python/i.test(message) &&
    /executable file not found|no such file or directory|python executable not in PATH/i.test(
      message
    )
  );
}

/**
 * A plugin failure as one sentence.
 *
 * `callGQL` throws GraphQL's error array JSON-stringified, which is unreadable
 * in a notice; take the first message out. A message from the backend is a
 * JSON `{code, params}` that the catalog translates; anything else — an
 * unexpected Python exception — is shown as the raw text it is, which is what
 * a bug report needs.
 */
export function pluginErrorMessage(error: unknown): string {
  const message = errorText(error);
  const serverMessage = parseServerMessage(message);
  if (serverMessage) {
    const text = t(`server.${serverMessage.code}`, serverMessage.params);
    if (text !== `server.${serverMessage.code}`) return text;
    return serverMessage.code;
  }

  if (isMissingPython(error)) {
    return t("error.pluginNoPython");
  }
  if (/exit status \d+/.test(message)) {
    return `${t("error.pluginExit")}：${message}`;
  }
  return message;
}
