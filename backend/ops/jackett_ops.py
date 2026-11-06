"""The advanced panel's two pre-search lookups: configured sites and caps."""

from ..services import jackett


def indexers(ctx):
    """`t=indexers` — the sites the panel can offer before a first search."""
    return {"mode": "indexers", "indexers": jackett.fetch_indexers(ctx.config)}


def caps(ctx):
    """`t=caps` per selected site — the category union the picker shows."""
    return {
        "mode": "caps",
        "caps": jackett.fetch_caps(ctx.config, ctx.raw_arg("indexers", [])),
    }
