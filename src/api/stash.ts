import { appUrl } from "@/lib/url";

/**
 * A GraphQL request to the Stash instance the plugin is running on.
 *
 * This is the plugin's only channel to the library; it uses the page's own
 * session, so no key is sent. GraphQL errors are thrown as a plain Error with
 * the server's message — callers either show it or classify it themselves.
 */
export async function callGQL<T = unknown>(
  query: string,
  variables?: Record<string, unknown>
): Promise<T> {
  const payload: Record<string, unknown> = { query };
  if (variables) payload.variables = variables;

  const response = await fetch(appUrl("/graphql"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`GraphQL request failed: HTTP ${response.status}`);
  }

  const body = (await response.json()) as { data?: T; errors?: unknown[] };
  // An empty list is a spec-legal "no errors": it is not a failure.
  if (body.errors?.length) throw new Error(JSON.stringify(body.errors));
  return body.data as T;
}
