/**
 * The local records behind a set of box ids, for the scene on screen.
 *
 * The box performers, tags and studio each resolve through the same dance: ask
 * the shared link lookup for the ids, keep the answer while the endpoint is
 * still the one that asked, and fall back to nothing otherwise. The lookup
 * coalesces cards that mount together and caches answers for the page, so the
 * hook adds no request of its own.
 */
import { React } from "@/ui/react";

const EMPTY = new Map<string, never>();

export function useLocalLinks<T>(
  endpoint: string,
  ids: readonly string[],
  lookup: (endpoint: string, ids: string[]) => Promise<Map<string, T>>
): ReadonlyMap<string, T> {
  const [answer, setAnswer] = React.useState<{
    endpoint: string;
    byId: ReadonlyMap<string, T>;
  } | null>(null);

  React.useEffect(() => {
    if (!endpoint || !ids.length) return;
    let live = true;
    lookup(endpoint, ids.slice()).then((byId) => {
      if (live) setAnswer({ endpoint, byId });
    });
    return () => {
      live = false;
    };
  }, [endpoint, ids, lookup]);

  // An answer for the previous endpoint never describes this one.
  return answer && answer.endpoint === endpoint
    ? answer.byId
    : (EMPTY as unknown as ReadonlyMap<string, T>);
}
