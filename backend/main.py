"""Mode dispatch and the only writer of the result line.

Stash reads the plugin's answer from one stdout line. Every path through this
module writes exactly one: a handler's return value becomes `{"output": ...}`,
a `PluginError` becomes `{"error": ...}`, and anything else is logged to stderr
with a traceback and reported as an error too.
"""

import os
import sys
import traceback

from . import log, protocol
from .context import Ctx
from .errors import PluginError
from .ops import (
    diagnostics,
    downloads_action,
    jackett_ops,
    path_probe,
    push,
    search,
    store,
    tasks,
)
from .store import requests as request_log


def _caller(ctx, mode):
    """The label the request log puts on this process's source calls."""
    if mode in ("store", "image"):
        return str(ctx.arg("op", "load") or "load")
    if mode == "task":
        return "task " + str(ctx.arg("task") or "").strip().lower()
    return mode


def _store(ctx):
    """Both `store` and `image` modes reach the same op registry."""
    op = ctx.arg("op", "load") or "load"
    return store.run(op, ctx.raw_arg("payload", {}), ctx.plugin_dir, ctx.stash)


MODES = {
    "search": search.run,
    "push_download": push.run,
    "download_action": downloads_action.run,
    "path_probe": path_probe.run,
    "test_indexer": diagnostics.indexer_check,
    "test_downloader": diagnostics.downloader_check,
    "indexers": jackett_ops.indexers,
    "caps": jackett_ops.caps,
    "store": _store,
    "image": _store,
    "task": tasks.run,
}


def main(plugin_dir, argv=None):
    try:
        fragment = protocol.read_fragment(argv)
        ctx = Ctx(fragment, plugin_dir)
        mode = (ctx.mode or "").strip()
        handler = MODES.get(mode)
        if handler is None:
            # Not fatal: Stash gets the error and the process still succeeds.
            raise PluginError("main.unknownMode", mode=mode or "(empty)")
        # Every source call this process makes is logged under the operation
        # that asked for it (stats.box reads it back).
        request_log.configure(plugin_dir, _caller(ctx, mode))
        protocol.emit_result(handler(ctx))
    except PluginError as exc:
        protocol.emit_error(exc.wire())
    except Exception as exc:
        log.error("FATAL: {!r}".format(exc))
        traceback.print_exc(file=sys.stderr)
        # stdout is the only result channel; an exception has to come back
        # through it too or the frontend just waits for a timeout.
        protocol.emit_error("{}: {}".format(type(exc).__name__, exc))
        sys.exit(1)


def plugin_root():
    """The plugin directory (the parent of this package)."""
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
