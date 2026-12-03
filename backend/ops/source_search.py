"""One search on the source itself: the cards the term found.

The Discover page's search mode asks the source, not the catalog, so a film
the plugin has never crawled — nobody subscribed to its performer, no studio
page was opened — is still one query away. `searchScenes` is the source's own
full-text search: every token is matched against the scene's title, code,
date, performers and studio (aliases included), and one request answers both
the count and the page.

The rows are stored like any other source page (the catalog is the plugin's
mirror of what it has seen), and come back as cards in the source's relevance
order — the store's own sort would reorder them away from that ranking.
"""

from ..services import box as box_service
from ..services import capabilities, queries, sources
from ..store import catalog, fields

# The source's per-page maximum, and the one-shot window the page draws from.
PER_PAGE = 100


def run(conn, payload, plugin_dir=None, stash=None):
    endpoint = fields.part(payload, "endpoint")
    term = fields.optional_text(payload.get("q"), 300).strip()
    if not term:
        return {"endpoint": endpoint, "count": 0, "scenes": []}

    boxes = sources.boxes_from(payload, stash)
    box = boxes.get(endpoint)
    if box is None:
        raise ValueError("source is not configured")
    cap = capabilities.ensure(conn, endpoint, box)
    if not cap or cap["status"] != capabilities.SUPPORTED:
        raise ValueError(
            "source is unavailable: {}".format(
                capabilities.unavailable_detail(cap)
            )
        )

    page = box_service.search_scenes(box, term, per_page=PER_PAGE)
    rows = [row for row in queries.catalog_rows(page) if row.get("id")]
    if rows:
        catalog.upsert(conn, {"endpoint": endpoint, "scenes": rows}, plugin_dir)

    pairs = [(endpoint, row["id"]) for row in rows]
    cards = catalog.cards_for(conn, pairs, plugin_dir)
    scenes = [cards[pair] for pair in pairs if pair in cards]
    catalog.states(conn, scenes)
    return {
        "endpoint": endpoint,
        "count": int(page.get("count") or 0),
        "scenes": scenes,
    }
