import { PLUGIN_ID } from "@/constants";
import { getLocale, t } from "@/lib/i18n";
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

/**
 * The same call for an operation whose answer reaches the user.
 *
 * The backend writes its human-facing text in the UI language; it reads
 * `args.lang`. Ops whose output never surfaces (the catalog) skip this.
 */
export async function runLocalizedOp<T = unknown>(
  args: Record<string, unknown>
): Promise<T> {
  return runPluginOp<T>({
    ...args,
    // The Python backend speaks Chinese or English only.
    lang: getLocale().startsWith("zh") ? "zh" : "en",
  });
}

/**
 * A plugin failure as one sentence.
 *
 * `callGQL` throws GraphQL's error array JSON-stringified, which is unreadable
 * in a notice; take the first message out. Two Go-level failures are translated
 * into something a user can act on — the official Docker image ships without
 * `python3`, and the raw error only says "executable file not found".
 */
export function pluginErrorMessage(error: unknown): string {
  const raw = String(
    (error as { message?: unknown } | null)?.message ?? error ?? ""
  );
  let message = raw;
  try {
    const parsed = JSON.parse(raw) as Array<{ message?: string }> | unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length &&
      typeof parsed[0]?.message === "string"
    ) {
      message = parsed[0].message;
    }
  } catch {
    // Not JSON: the message was already a sentence.
  }

  if (
    /executable file not found|no such file or directory/i.test(message) &&
    /python/i.test(message)
  ) {
    return t("error.pluginNoPython");
  }
  if (/exit status \d+/.test(message)) {
    return `${t("error.pluginExit")}：${message}`;
  }
  return message;
}
