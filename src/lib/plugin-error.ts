/**
 * A failed plugin operation as one sentence.
 *
 * The backend never writes a sentence: it raises a code and parameters, and
 * Stash surfaces the JSON object verbatim as a GraphQL error message. The
 * helpers here turn that wire message into the catalog's words, or show the
 * raw text of an unexpected failure, which is what a bug report needs.
 *
 * They are a leaf module: only the catalogs are read.
 */
import { t } from "@/lib/i18n";

/** A message the backend sends instead of a sentence: `{"code", "params"}`. */
export interface ServerMessage {
  code: string;
  params?: Record<string, string | number>;
}

/** A diagnostics field: a message, several parts, or a third-party body. */
export type ServerText = string | ServerMessage | ServerMessage[];

/**
 * One backend message in the UI language, or null for a code the catalog does
 * not know.
 *
 * A message that carries an HTTP status opens with it: the status has one
 * wording (`sdl.error.httpReason`), and the code's own sentence is the reason
 * after it. `common.httpStatus` is the exception — it is the fallback for a
 * status with no reason of its own.
 */
function translate(message: ServerMessage): string | null {
  const key = `server.${message.code}`;
  const text = t(key, message.params);
  if (text === key) return null;
  const status = message.params?.status;
  if (status === undefined || message.code === "common.httpStatus") {
    return text;
  }
  return t("sdl.error.httpReason", { status, reason: text });
}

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
  return translate(value) ?? value.code;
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
    return translate(serverMessage) ?? serverMessage.code;
  }

  if (/exit status \d+/.test(message)) {
    return `${t("sdl.error.pluginExit")}：${message}`;
  }
  return message;
}
