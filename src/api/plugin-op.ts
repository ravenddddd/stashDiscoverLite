import { PLUGIN_ID } from "../constants";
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
