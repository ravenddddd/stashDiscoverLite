"""An indexer search: one merged, deduped result set for the search panel."""

from ..core import protocol
from ..core.errors import PluginError
from ..services import indexer


def run(ctx):
    query = protocol.safe_text(ctx.arg("query", ""))
    if not query:
        raise PluginError("search.noQuery")
    # The panel may name a provider for this search only; the settings hold
    # the default. Overriding the copy keeps every helper reading the same key.
    kind = protocol.safe_text(ctx.arg("type", "")).strip().lower()
    cfg = {**ctx.config, "indexerType": kind} if kind else ctx.config
    indexer.require_enabled(cfg)
    return indexer.search(cfg, query, ctx.arg("cat", ""), ctx.raw_arg("indexers", []))
