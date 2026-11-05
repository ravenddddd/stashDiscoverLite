/**
 * The one detail the floating performer card adds: age and country.
 *
 * A box scene only carries a performer's name and avatar, so the card asks the
 * same source for the birth date and country, through the shared box throttle.
 * Failure is not an error state — the card simply shows no badges.
 */
import { boxRateLimiter, callBoxGQL } from "@/api/boxes";
import { type StashBox, boxKey } from "@/config/boxes";
import { ageFromBirthDate } from "@/lib/performer-text";

export interface PerformerProfile {
  age: string;
  country: string;
}

const EMPTY: PerformerProfile = { age: "", country: "" };

export async function fetchPerformerProfile(
  box: StashBox,
  performerId: string
): Promise<PerformerProfile> {
  try {
    const data = await boxRateLimiter.submit(() =>
      callBoxGQL<{
        findPerformer?: {
          birth_date?: string | null;
          country?: string | null;
        } | null;
      }>(
        box.endpoint,
        boxKey(box),
        "query($id:ID!){findPerformer(id:$id){id birth_date country}}",
        { id: performerId }
      )
    );
    const performer = data?.findPerformer ?? {};
    return {
      age: ageFromBirthDate(performer.birth_date),
      country: performer.country ?? "",
    };
  } catch {
    return EMPTY;
  }
}
