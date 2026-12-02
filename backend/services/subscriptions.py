"""Subscriptions: a state Stash itself carries, not a table of ours.

The state is one custom field on the performer, studio or tag —
`plugin.stashDiscoverLite.state`, `subscribed` or `ignored` — so it is visible
and editable in Stash's own UI, survives anything the plugin does, and has
exactly one source of truth. One field rather than two flags because the two
states are exclusive: ignoring an entity is what stops it being followed, and
clearing the field is what leaves it as neither.

Stash stores custom fields per entity as a JSON map and its update inputs take
`{partial, remove}`; the page writes them directly through GraphQL (see
`features/entity/entity-state-api.ts`), so this module only reads.

The sync asks for the entities whose value is `subscribed`, with a custom-field
filter: `MATCHES_REGEX "^subscribed$"` is the exact word, so an `ignored`
entity — or a value Stash's editor let a typo through — is not followed.
"""

STATE_FIELD = "plugin.stashDiscoverLite.state"
SUBSCRIBED = "^subscribed$"

_QUERIES = {
    # The performer query carries the card fields the performers page draws:
    # the library's own portrait and counts, and the favourite mark. The other
    # kinds only need the id/name/link the sync walks with.
    "performer": (
        "query($f:PerformerFilterType!){findPerformers(performer_filter:$f,"
        " filter:{per_page:-1}){performers{id name image_path favorite"
        " alias_list scene_count image_count gender birthdate country"
        " stash_ids{endpoint stash_id}}}}",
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


def subscribed(stash, kind=None):
    """The subscribed entities, one row per (entity, source) link.

    A row's shape matches what the sync's target builder wants:
    `{entity_type, local_id, endpoint, stash_id}`. `kind` asks for one entity
    type; the performers page has no use for the studios and tags and skips
    their two queries.
    """
    rows = []
    for entity_type, (query, field, collection) in _QUERIES.items():
        if kind and entity_type != kind:
            continue
        data = stash.graphql(query, {
            "f": {
                "custom_fields": [
                    {
                        "field": STATE_FIELD,
                        "value": [SUBSCRIBED],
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
                    # Performer rows carry the card fields; the other kinds'
                    # queries do not ask for them.
                    "image": entity.get("image_path") or None,
                    "aliases": entity.get("alias_list") or [],
                    "favorite": entity.get("favorite") is True,
                    "scene_count": int(entity.get("scene_count") or 0),
                    "image_count": int(entity.get("image_count") or 0),
                    "gender": entity.get("gender") or None,
                    "birth_date": entity.get("birthdate") or None,
                    "country": entity.get("country") or None,
                })
    return rows
