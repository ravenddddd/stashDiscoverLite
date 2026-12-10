import { PLUGIN_ID } from "@/constants";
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
 * One store operation: the plugin's own SQLite (catalog, ledger, mirrors).
 *
 * The store answers on one channel — an `op` name and a payload — so this
 * wrapper keeps `mode: "store"` in one place and the call sites read as the
 * operation they ask for. No payload is sent when the op takes none.
 */
export function storeOp<T = unknown>(
  op: string,
  payload?: Record<string, unknown>
): Promise<T> {
  return runPluginOp<T>(
    payload === undefined
      ? { mode: "store", op }
      : { mode: "store", op, payload }
  );
}

// The wire message's words are a leaf module now; re-exported so the many
// callers that read them from this module keep working.
export {
  isMissingPython,
  pluginErrorCode,
  pluginErrorMessage,
  serverText,
  type ServerMessage,
  type ServerText,
} from "@/lib/plugin-error";
