/**
 * The groups and tags an import can add, read once for a dialog.
 *
 * The download policy editor and the Whisparr dialogs all ask Stash for the
 * same two lists and draw them the same way: a group with its cover, studio
 * and date, and a flat tag list. One hook keeps the two selects in step. The
 * query waits while `enabled` is false, so a dialog whose selects are hidden
 * asks Stash for nothing.
 */
import { callGQL } from "@/api/stash";
import { React } from "@/ui/react";
import { useMountedRef } from "@/ui/hooks/use-mounted-ref";
import type { MultiOption } from "@/ui/controls/multi-select";

export interface ImportGroupRow {
  id: string;
  name: string;
  date?: string | null;
  front_image_path?: string | null;
  studio?: { name?: string } | null;
}

export interface ImportTagRow {
  id: string;
  name: string;
}

const GROUPS_QUERY =
  "query{findGroups(filter:{per_page:-1}){groups{id name date front_image_path studio{name}}}}";
const TAGS_QUERY = "query{findTags(filter:{per_page:-1}){tags{id name}}}";

export interface ImportOptions {
  groups: ImportGroupRow[];
  tags: ImportTagRow[];
  groupOptions: MultiOption[];
  tagOptions: MultiOption[];
}

export function useImportOptions(enabled = true): ImportOptions {
  const [groups, setGroups] = React.useState<ImportGroupRow[]>([]);
  const [tags, setTags] = React.useState<ImportTagRow[]>([]);
  const mounted = useMountedRef();

  React.useEffect(() => {
    if (!enabled) return;
    callGQL<{ findGroups?: { groups?: ImportGroupRow[] } }>(GROUPS_QUERY)
      .then((data) => {
        if (mounted.current) setGroups(data?.findGroups?.groups ?? []);
      })
      .catch(() => undefined);
    callGQL<{ findTags?: { tags?: ImportTagRow[] } }>(TAGS_QUERY)
      .then((data) => {
        if (mounted.current) setTags(data?.findTags?.tags ?? []);
      })
      .catch(() => undefined);
  }, [enabled]);

  return {
    groups,
    tags,
    groupOptions: groups.map((group) => ({
      id: group.id,
      name: group.name,
      image: group.front_image_path || undefined,
      details: [group.studio?.name, group.date].filter((line): line is string =>
        Boolean(line)
      ),
    })),
    tagOptions: tags.map((tag) => ({ id: tag.id, name: tag.name })),
  };
}
