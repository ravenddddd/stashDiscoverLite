"""The advanced panel's two pre-search lookups: configured sites and caps."""

from ..core import protocol
from ..services import indexer


def _config(ctx):
    """The settings with this request's provider, when it names one."""
    kind = protocol.safe_text(ctx.arg("provider", "")).strip().lower()
    return {**ctx.config, "indexerType": kind} if kind else ctx.config


def indexers(ctx):
    """`t=indexers` — the sites the panel can offer before a first search."""
    return {"mode": "indexers", "indexers": indexer.fetch_indexers(_config(ctx))}


def caps(ctx):
    """`t=caps` per selected site — the category union the picker shows."""
    return {
        "mode": "caps",
        "caps": indexer.fetch_caps(_config(ctx), ctx.raw_arg("indexers", [])),
    }
