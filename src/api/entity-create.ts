/**
 * Creating a library record for an entity that only the source has.
 *
 * The one write this plugin makes to Stash's own entities besides the state
 * field. It asks for the id back and nothing else, so Stash's Apollo cache is
 * untouched — the page re-reads the entity through its normal lookup once the
 * press is over.
 *
 * The inputs are Stash's create inputs; the fields this plugin fills come from
 * the source's profile, and only the ones the source gave in Stash's own
 * vocabulary (see `import-input.ts`).
 */
import { callGQL } from "./stash";

export type CreateKind = "performer" | "studio" | "tag";

const CREATE: Record<CreateKind, { input: string; field: string }> = {
  performer: { input: "PerformerCreateInput", field: "performerCreate" },
  studio: { input: "StudioCreateInput", field: "studioCreate" },
  tag: { input: "TagCreateInput", field: "tagCreate" },
};

/** Creates the record and answers its local id. */
export async function createEntity(
  kind: CreateKind,
  input: Record<string, unknown>
): Promise<string> {
  const spec = CREATE[kind];
  const data = await callGQL<Record<string, { id?: string } | null>>(
    `mutation($input:${spec.input}!){${spec.field}(input:$input){id}}`,
    { input }
  );
  const id = data?.[spec.field]?.id;
  if (!id) throw new Error(`${spec.field} answered no id`);
  return String(id);
}
