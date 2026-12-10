"""An indexer search: one merged, deduped result set for the search panel."""

from ..core.errors import PluginError
from ..services import indexer


def run(ctx):
    query = ctx.arg("query", "")
    if not query:
        raise PluginError("search.noQuery")
    # The panel may name a provider for this search only; the settings hold
    # the default. Overriding the copy keeps every helper reading the same key.
    cfg = indexer.with_provider(ctx.config, ctx.arg("type", ""))
    indexer.require_enabled(cfg)
    return indexer.search(cfg, query, ctx.arg("cat", ""), ctx.raw_arg("indexers", []))
