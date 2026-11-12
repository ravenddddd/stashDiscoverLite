"""The advanced panel's two pre-search lookups: configured sites and caps."""

from ..services import indexer


def indexers(ctx):
    """`t=indexers` — the sites the panel can offer before a first search."""
    return {"mode": "indexers", "indexers": indexer.fetch_indexers(ctx.config)}


def caps(ctx):
    """`t=caps` per selected site — the category union the picker shows."""
    return {
        "mode": "caps",
        "caps": indexer.fetch_caps(ctx.config, ctx.raw_arg("indexers", [])),
    }
