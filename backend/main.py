"""Mode dispatch and the only writer of the result line.

Stash reads the plugin's answer from one stdout line. Every path through this
module writes exactly one: a handler's return value becomes `{"output": ...}`,
a `PluginError` becomes `{"error": ...}`, and anything else is logged to stderr
with a traceback and reported as an error too.
"""

import os
import sys
import traceback

from . import logging, protocol
from .context import Ctx
from .errors import PluginError
from .ops import diagnostics, jackett_ops, push, search, store


def _store(ctx):
    """Both `store` and `image` modes reach the same op registry."""
    op = ctx.arg("op", "load") or "load"
    return store.run(op, ctx.raw_arg("payload", {}), ctx.plugin_dir)


MODES = {
    "search": search.run,
    "push_download": push.run,
    "test": diagnostics.run,
    "indexers": jackett_ops.indexers,
    "caps": jackett_ops.caps,
    "store": _store,
    "image": _store,
}


def main(plugin_dir, argv=None):
    zh = True
    try:
        fragment = protocol.read_fragment(argv)
        ctx = Ctx(fragment, plugin_dir)
        zh = ctx.zh
        mode = (ctx.mode or "").strip()
        handler = MODES.get(mode)
        if handler is None:
            # Not fatal: Stash gets the error and the process still succeeds.
            protocol.emit_error(
                "Unknown mode: {}".format(mode or "(empty)")
            )
            return
        protocol.emit_result(handler(ctx))
    except PluginError as exc:
        protocol.emit_error(exc.message(zh))
    except Exception as exc:
        logging.error("FATAL: {!r}".format(exc))
        traceback.print_exc(file=sys.stderr)
        # stdout is the only result channel; an exception has to come back
        # through it too or the frontend just waits for a timeout.
        protocol.emit_error("{}: {}".format(type(exc).__name__, exc))
        sys.exit(1)


def plugin_root():
    """The plugin directory (the parent of this package)."""
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
