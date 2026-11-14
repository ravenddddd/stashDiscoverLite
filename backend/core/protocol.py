"""The process boundary: one JSON fragment in, one JSON line out.

Stash hands the plugin a fragment whose `args` values are either plain values
or typed envelopes such as `{"str": "..."}`; and it reads the plugin's result
from a single stdout line shaped `{"output": ...}` or `{"error": ...}`. Both
conventions live here so no other module has to know them.
"""

import json
import os
import sys

from . import log


class PluginInput:
    def __init__(self, fragment):
        self._fragment = fragment if isinstance(fragment, dict) else {}
        self._args = self._fragment.get("args", {}) or {}

    @property
    def mode(self):
        return self._args.get("mode", "")

    @property
    def fragment(self):
        return self._fragment

    def arg(self, key, default=""):
        value = self._args.get(key, default)
        if isinstance(value, dict):
            return value.get("str", default)
        return value

    def raw_arg(self, key, default=None):
        # Objects and lists arrive as-is; arg()'s envelope unwrapping would
        # turn them into the default.
        return self._args.get(key, default)


def read_fragment(argv=None):
    """The fragment from argv[1] (a path or inline JSON) or from stdin."""
    argv = sys.argv if argv is None else argv
    if len(argv) > 1:
        arg = argv[1]
        if arg.endswith(".json") and os.path.isfile(arg):
            with open(arg, "r", encoding="utf-8") as handle:
                fragment = json.load(handle)
            try:
                os.unlink(arg)
            except OSError:
                pass
            return fragment
        return json.loads(arg)
    return json.loads(sys.stdin.read())


def safe_text(value):
    """Replace lone surrogates a code-page decode left in the string.

    A Windows process whose stdin was decoded with the local code page can
    carry U+DC80..DCFF; such a character cannot be encoded as UTF-8, so it
    breaks `urllib.parse.quote` and `json.dumps` much later. Replacing it here
    costs one failed search instead of the whole call.
    """
    if not isinstance(value, str):
        return value
    try:
        value.encode("utf-8")
        return value
    except UnicodeEncodeError:
        return value.encode("utf-8", "replace").decode("utf-8")


def emit_result(obj):
    """The one line stdout carries. Nothing is logged for it: an operation that
    succeeds is the normal case, and a page makes several of them per visit —
    the log is for the ones that did not."""
    print(json.dumps({"output": obj}, ensure_ascii=False), flush=True)


def emit_error(msg):
    log.warn("error → {}".format(msg[:200]))
    print(json.dumps({"error": msg}, ensure_ascii=False), flush=True)
