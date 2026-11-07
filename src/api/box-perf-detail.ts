/**
 * The full performer profile from a stash-box, fetched once and shared.
 *
 * The floating performer card and the import preview used to ask for
 * different field sets: the card a subset (~2.2KB), the import a full profile
 * (~4.3KB) that repeated name/aliases/images/gender/country/birth_date and
 * cost a second round trip. Now both read the full profile from one cache, so
 * the import preview opens with no request and a reopened card does not ask
 * again. The TTL is ten minutes — a source profile does not change under a
 * user who is looking at it.
 */
import { callBoxGQL } from "./boxes";

const DETAIL_QUERY =
  "query($id:ID!){findPerformer(id:$id){id name disambiguation aliases deleted " +
  "gender country birth_date death_date urls{url} images{url} height cup_size band_size " +
  "waist_size hip_size career_start_year career_end_year ethnicity hair_color eye_color " +
  "tattoos{location description} piercings{location description}}}";

const TTL_MS = 10 * 60 * 1000;
/** A cap on entries, so browsing many performers cannot grow memory forever. */
const MAX_ENTRIES = 64;

export type BoxPerformerDetail = Record<string, unknown> & { id?: string };

type Entry = { at: number; profile: BoxPerformerDetail };

const cache: Record<string, Entry> = Object.create(null);
const inflight: Record<
  string,
  Promise<BoxPerformerDetail | null>
> = Object.create(null);

function trim(): void {
  const keys = Object.keys(cache);
  if (keys.length <= MAX_ENTRIES) return;
  keys
    .sort((a, b) => (cache[a]?.at ?? 0) - (cache[b]?.at ?? 0))
    .slice(0, keys.length - MAX_ENTRIES)
    .forEach((key) => {
      delete cache[key];
    });
}

/**
 * The profile, or null. A failure is never cached: each caller already has a
 * fallback — the card hides those rows, the import falls back to the minimal
 * name-plus-source-id profile.
 */
export function boxPerfDetail(
  endpoint: string,
  apiKey: string,
  stashId: string,
  timeoutMs?: number
): Promise<BoxPerformerDetail | null> {
  const key = `${endpoint ?? ""}|${stashId ?? ""}`;
  const hit = cache[key];
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.profile);
  if (inflight[key]) return inflight[key];

  const id = key.slice(key.indexOf("|") + 1);
  const request = callBoxGQL<{ findPerformer?: BoxPerformerDetail | null }>(
    endpoint,
    apiKey,
    DETAIL_QUERY,
    { id },
    timeoutMs || 12000
  )
    .then((result) => {
      const profile = result?.findPerformer ?? null;
      if (profile) {
        cache[key] = { at: Date.now(), profile };
        trim();
      }
      return profile;
    })
    .catch((error: unknown) => {
      console.warn(
        "[SDR] performer detail failed:",
        (error as Error | null)?.message ?? error
      );
      return null;
    });

  // A second call while the first is in flight joins it — common when the card
  // opens and the user clicks Import immediately. `request` never rejects.
  const shared = request.then((profile) => {
    delete inflight[key];
    return profile;
  });
  inflight[key] = shared;
  return shared;
}
