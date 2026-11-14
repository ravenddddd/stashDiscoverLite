"""Which of the picker's entities the library already holds.

The filter's pickers offer stash-box entities; "is this one in the library"
is Stash's answer, not the catalog's. One query per kind returns the stash ids
every local record carries, and the picker marks the rest as cloud-only.

No cache on purpose: a picker is opened per section, the query asks for ids
only, and an op runs in its own process — a memory cache would die with it
while a table for twelve-hour timestamps is more machinery than a sidebar
deserves. If Stash cannot answer, the caller leaves the field unset and the
picker draws no cloud: an unmarked entity is honest, a wrongly marked one is
not.
"""

KINDS = {
    "performers": ("findPerformers", "performers"),
    "studios": ("findStudios", "studios"),
    "tags": ("findTags", "tags"),
}

QUERY = (
    "query($filter: FindFilterType) {"
    " %s(filter: $filter) { %s { stash_ids { endpoint stash_id } } } }"
)


def known_ids(stash, endpoint, kind):
    """The stash ids of this kind the library holds, for one source.

    `endpoint` filters the links to that source; an empty endpoint means the
    caller wants them all (a picker over every source at once).
    """
    spec = KINDS.get(kind)
    if spec is None or stash is None:
        return None
    field, collection = spec
    try:
        data = stash.graphql(QUERY % (field, collection), {"filter": {"per_page": -1}})
    except Exception:
        # No answer means no marking, not a failed picker.
        return None

    rows = ((data or {}).get(field) or {}).get(collection) or []
    wanted = str(endpoint or "").strip().lower()
    known = set()
    for row in rows:
        for link in row.get("stash_ids") or []:
            link_endpoint = str(link.get("endpoint") or "").strip().lower()
            if wanted and link_endpoint != wanted:
                continue
            stash_id = str(link.get("stash_id") or "").strip()
            if stash_id:
                known.add(stash_id.lower())
    return known
