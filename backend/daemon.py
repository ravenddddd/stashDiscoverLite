"""The resident sync worker.

Stash runs a plugin process only while an operation is in flight, so a sync on
a schedule needs a process of its own. This is that process: it ticks, sleeps,
and exits when told to, when the plugin's code changed underneath it, or when
its control file says so.

It is started detached (see `ops/sync_daemon.py`) with a runtime file holding
everything it needs — the Stash connection, the API key if there is one, and
the plugin directory. It never talks to the browser.
"""

import json
import os
import signal
import sys
import time
import traceback

# Running `python backend/daemon.py` puts `backend/` at the front of sys.path
# (the script's directory), where `backend/http.py` shadows the standard
# library's `http` module and every `urllib` import fails. Drop it, then put
# the plugin directory — the parent — where the package can be imported.
_HERE = os.path.dirname(os.path.abspath(__file__))
_PLUGIN_DIR = os.path.dirname(_HERE)
while _HERE in sys.path:
    sys.path.remove(_HERE)
if _PLUGIN_DIR not in sys.path:
    sys.path.insert(0, _PLUGIN_DIR)

MANIFEST = "stashDiscover-ravend.yml"
DEFAULT_INTERVAL = 300


def read_version(plugin_dir):
    """The version line of the manifest, without a YAML dependency."""
    try:
        with open(
            os.path.join(plugin_dir, MANIFEST), "r", encoding="utf-8"
        ) as handle:
            for line in handle:
                if line.strip().startswith("version:"):
                    return line.split(":", 1)[1].strip()
    except OSError:
        return ""
    return ""


def tick_once(runtime):
    """One heartbeat + at most one job, through the same store op the UI uses."""
    from backend.context import Ctx
    from backend.ops import store

    fragment = {
        "server_connection": runtime.get("connection") or {},
        "args": {"mode": "store", "op": "sync.tick", "payload": {}},
    }
    ctx = Ctx(fragment, runtime["plugin_dir"])
    return store.run(
        "sync.tick", {"source": "daemon"}, runtime["plugin_dir"], ctx.stash
    )


def run(runtime_path, sleep=time.sleep):
    with open(runtime_path, "r", encoding="utf-8") as handle:
        runtime = json.load(handle)
    plugin_dir = runtime["plugin_dir"]
    interval = int(runtime.get("interval_seconds") or DEFAULT_INTERVAL)
    control = runtime.get("control") or ""
    # Check for stop and for an upgrade every few seconds, not once per
    # interval: a worker asleep for five minutes cannot be stopped promptly.
    slice_seconds = min(5, interval)

    stopping = {"value": False}

    def _stop(_signum, _frame):
        stopping["value"] = True

    for name in ("SIGTERM", "SIGINT"):
        signal.signal(getattr(signal, name, signal.SIGTERM), _stop)

    last_tick = None
    while not stopping["value"]:
        if control and os.path.exists(control):
            break
        current = read_version(plugin_dir)
        if current and runtime.get("version") and current != runtime["version"]:
            # The plugin directory was replaced by an update; this process is
            # running code that no longer exists on disk.
            break
        now = time.monotonic()
        if last_tick is None or now - last_tick >= interval:
            try:
                tick_once(runtime)
            except Exception:  # a bad tick must not take the worker down
                traceback.print_exc()
            last_tick = now
        sleep(slice_seconds)
    return 0


if __name__ == "__main__":
    sys.exit(run(sys.argv[1] if len(sys.argv) > 1 else ""))
