"""Subscriptions: a flag Stash itself carries, not a table of ours.

A subscription is a custom field on the performer, studio or tag —
`plugin.stashDiscoverLite.subscribed` — so it is visible and editable in
Stash's own UI, survives anything the plugin does, and has exactly one source
of truth. The mark is the key's presence (written as `"true"`), the same shape
Watchtower-style plugins use: clearing it removes the key rather than storing
`"false"`.

Stash stores custom fields per entity as a JSON map and its update inputs take
`{partial, remove}`, so a write is a merge or a delete — there is no need to
read the map back and rewrite it.

The sync asks for the subscribed entities with a custom-field filter: the key
must exist and hold a non-empty value, which `MATCHES_REGEX ".+"` expresses
(a hand-edited `yes` counts, as it should).
"""

SUBSCRIBED_FIELD = "plugin.stashDiscoverLite.subscribed"
SUBSCRIBED_VALUE = "true"

_QUERIES = {
    "performer": (
        "query($f:PerformerFilterType!){findPerformers(performer_filter:$f,"
        " filter:{per_page:-1}){performers{id name stash_ids{endpoint stash_id}}}}",
        "findPerformers",
        "performers",
    ),
    "studio": (
        "query($f:StudioFilterType!){findStudios(studio_filter:$f,"
        " filter:{per_page:-1}){studios{id name stash_ids{endpoint stash_id}}}}",
        "findStudios",
        "studios",
    ),
    "tag": (
        "query($f:TagFilterType!){findTags(tag_filter:$f,"
        " filter:{per_page:-1}){tags{id name stash_ids{endpoint stash_id}}}}",
        "findTags",
        "tags",
    ),
}

_MUTATIONS = {
    "performer": "mutation($input:PerformerUpdateInput!)"
    "{performerUpdate(input:$input){id}}",
    "studio": "mutation($input:StudioUpdateInput!){studioUpdate(input:$input){id}}",
    "tag": "mutation($input:TagUpdateInput!){tagUpdate(input:$input){id}}",
}


def subscribed(stash):
    """The subscribed entities, one row per (entity, source) link.

    A row's shape matches what the sync's target builder wants:
    `{entity_type, local_id, endpoint, stash_id}`.
    """
    rows = []
    for entity_type, (query, field, collection) in _QUERIES.items():
        data = stash.graphql(query, {
            "f": {
                "custom_fields": [
                    {
                        "field": SUBSCRIBED_FIELD,
                        "value": [".+"],
                        "modifier": "MATCHES_REGEX",
                    }
                ]
            }
        })
        block = data.get(field) or {}
        for entity in block.get(collection) or []:
            local_id = str(entity.get("id") or "")
            for link in entity.get("stash_ids") or []:
                endpoint = str(link.get("endpoint") or "").strip().lower()
                stash_id = str(link.get("stash_id") or "").strip().lower()
                if not endpoint or not stash_id or not local_id:
                    continue
                rows.append({
                    "entity_type": entity_type,
                    "local_id": local_id,
                    "name": entity.get("name") or "",
                    "endpoint": endpoint,
                    "stash_id": stash_id,
                })
    return rows


def set_subscribed(stash, entity_type, local_id, on=True):
    """Mark an entity, or clear the mark. Only the one key is touched."""
    entity_type = str(entity_type or "").strip().lower()
    if entity_type not in _MUTATIONS:
        raise ValueError("entity_type must be performer, studio or tag")
    local_id = str(local_id or "").strip()
    if not local_id:
        raise ValueError("local_id is required")
    custom_fields = (
        {"partial": {SUBSCRIBED_FIELD: SUBSCRIBED_VALUE}}
        if on
        else {"remove": [SUBSCRIBED_FIELD]}
    )
    stash.graphql(
        _MUTATIONS[entity_type],
        {"input": {"id": local_id, "custom_fields": custom_fields}},
    )
    return {"entity_type": entity_type, "local_id": local_id, "subscribed": bool(on)}
