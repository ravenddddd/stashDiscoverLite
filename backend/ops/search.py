"""An indexer search: one merged, deduped result set for the search panel."""

from ..core import protocol
from ..core.errors import PluginError
from ..services import indexer


def run(ctx):
    query = protocol.safe_text(ctx.arg("query", ""))
    if not query:
        raise PluginError("search.noQuery")
    indexer.require_enabled(ctx.config)
    return indexer.search(
        ctx.config, query, ctx.arg("cat", ""), ctx.raw_arg("indexers", [])
    )
