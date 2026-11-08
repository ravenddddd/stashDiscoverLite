"""A Jackett search: one merged, deduped result set for the search panel."""

from .. import protocol
from ..errors import PluginError
from ..services import jackett


def run(ctx):
    query = protocol.safe_text(ctx.arg("query", ""))
    if not query:
        raise PluginError("search.noQuery")
    jackett.require_enabled(ctx.config)
    return jackett.search(
        ctx.config, query, ctx.arg("cat", ""), ctx.raw_arg("indexers", [])
    )
