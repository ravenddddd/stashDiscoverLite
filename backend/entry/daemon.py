"""The resident heartbeat.

Stash runs a plugin process only while an operation is in flight, so something
has to be alive between them if `Sync` is ever to run on its own. This process
is that something — and it does exactly one thing: when the subscription feed
is due, it asks Stash to run the `Sync` plugin task. The crawl itself is a
Stash job, so a long walk has progress, appears in the task queue and can be
cancelled from there.

It is started detached (see `ops/sync_daemon.py`) with a runtime file holding
everything it needs — the Stash connection, the API key if there is one, and
the plugin directory. It never talks to the browser.
"""

import json
import os
import signal
import sys
import threading
import time
import traceback

# Running `python <dir>/backend/daemon.py` puts `backend/` at the front of
# sys.path, and anything in there that shares a name with a stdlib module can
# then shadow it: `backend/http.py` did, and every `urllib.request` import in
# this process died with "'http' is not a package". The module is `net.py` now,
# but the path entry still has to go: it is the script's directory, not a place
# to import from.
#
# Compared by realpath, and cwd-relative entries included: the launcher passes
# the plugin directory as it was given to the plugin, which is not always
# absolute, and an exact-string match misses "backend" — the entry that was
# breaking the daemon on the test host.
_HERE = os.path.realpath(os.path.dirname(os.path.abspath(__file__)))
_PLUGIN_DIR = os.path.dirname(os.path.dirname(_HERE))


def _without_script_dir(entries):
    kept = []
    for entry in entries:
        try:
            here = os.path.realpath(os.path.abspath(entry or os.getcwd()))
        except OSError:
            kept.append(entry)
            continue
        if here != _HERE:
            kept.append(entry)
    return kept


sys.path[:] = _without_script_dir(sys.path)
if _PLUGIN_DIR not in sys.path:
    sys.path.insert(0, _PLUGIN_DIR)

MANIFEST = "stashDiscoverLite.yml"
DEFAULT_INTERVAL = 300
DEFAULT_REFRESH_HOURS = 24
HEARTBEAT_KEY = "heartbeat"
DISPATCH_KEY = "dispatch"

# The download ledger has its own clock: seconds while a torrent is moving,
# a minute when the list is empty. A tick is one batch query per provider plus
# a local write, so it can be much more frequent than the sync's five minutes.
DOWNLOAD_ACTIVE_SECONDS = 5
DOWNLOAD_IDLE_SECONDS = 60
DOWNLOAD_ERROR_SECONDS = 30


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


def _truthy(value):
    if isinstance(value, bool):
        return value
    return str(value or "").strip().lower() in ("true", "1", "yes", "on")


def _positive_int(value, default):
    try:
        number = int(str(value or "").strip())
    except (TypeError, ValueError):
        return default
    return number if number > 0 else default


def _due(conn, interval_ms):
    """True when some subscription group (or the never-synced state) is due.

    The actual decision is `Sync`'s: this only answers "could anything be
    due?", so a group that regained its window still gets a run.
    """
    from backend.store import db, sync_state

    now = db.now_ms()
    keys = [
        row[0]
        for row in conn.execute(
            "SELECT key FROM sync_state WHERE key LIKE 'recent:%'"
        )
    ]
    if not keys:
        at = sync_state.get(conn, DISPATCH_KEY)
        return at <= 0 or now - at >= interval_ms
    for key in keys:
        at = sync_state.get(conn, key)
        if at <= 0 or now - at >= interval_ms:
            return True
    return False


def _busy(stash):
    """Another `Sync` is queued or running: do not add a second one."""
    try:
        for job in stash.job_queue():
            description = str(job.get("description") or "")
            if description.endswith(": Sync"):
                return True
    except Exception:
        # A failed queue read must not stop the heartbeat for good; a
        # duplicate `Sync` is harmless (it re-reads its own due clock).
        return False
    return False


def tick_once(runtime):
    """One heartbeat: mark alive, and dispatch `Sync` if it is due."""
    from backend.entry.context import Ctx
    from backend.store import db, schema, sync_state

    fragment = {
        "server_connection": runtime.get("connection") or {},
        "args": {"mode": "store", "op": "sync.daemon", "payload": {}},
    }
    ctx = Ctx(fragment, runtime["plugin_dir"])
    conn = db.connect(db.db_path(runtime["plugin_dir"]))
    try:
        schema.ensure_schema(conn)
        sync_state.mark(conn, HEARTBEAT_KEY)
        config = ctx.stash.config()
        # Absent or blank means the setting was never touched: on by default,
        # so a fresh install syncs between visits.
        wanted = config.get("syncEnabled", True)
        if isinstance(wanted, str) and not wanted.strip():
            wanted = True
        if not _truthy(wanted):
            return {"dispatched": False, "reason": "disabled"}
        interval = _positive_int(
            config.get("recentRefreshHours"), DEFAULT_REFRESH_HOURS
        ) * 60 * 60 * 1000
        if not _due(conn, interval):
            return {"dispatched": False, "reason": "fresh"}
        if _busy(ctx.stash):
            return {"dispatched": False, "reason": "busy"}
        job_id = ctx.stash.run_plugin_task("Sync")
        sync_state.mark(conn, DISPATCH_KEY)
        return {"dispatched": True, "job": job_id}
    finally:
        conn.close()


# The scene keys this process is importing right now. A row is `importing`
# while its thread works; this is what keeps the next tick from starting a
# second one — and, being per process, what lets a fresh daemon retry a row an
# older process left behind.
_imports_running = set()
_imports_lock = threading.Lock()


def _import_one(runtime, scene_key):
    """Imports one queued row; the ledger row is the only state it keeps."""
    from backend.core import settings as settings_service
    from backend.entry.context import Ctx
    from backend.services import importer
    from backend.store import db, schema
    from backend.store import downloads as ledger

    fragment = {
        "server_connection": runtime.get("connection") or {},
        "args": {"mode": "store", "op": "sync.daemon", "payload": {}},
    }
    try:
        ctx = Ctx(fragment, runtime["plugin_dir"])
        conn = db.connect(db.db_path(runtime["plugin_dir"]))
        try:
            schema.ensure_schema(conn)
            row = ledger.get(conn, scene_key)
            # The mapping belongs to the downloader that took the torrent, not
            # the one selected now: qB and Transmission mount different paths.
            cfg = ctx.stash.config()
            path_map = settings_service.import_path_mapping(
                cfg, (row or {}).get("provider")
            )
            importer.run_one(
                conn,
                ctx.stash,
                scene_key,
                runtime["plugin_dir"],
                path_map,
                {
                    # The field strategies, creation and cover/organized
                    # switches come from Stash's Identify defaults; only the
                    # plugin's own two switches travel here.
                    "metadata": settings_service.import_metadata(cfg),
                    "generate": settings_service.import_generate(cfg),
                },
            )
        finally:
            conn.close()
    except Exception:  # noqa: BLE001 - a crashed import stays in the row
        traceback.print_exc(file=sys.stderr)
    finally:
        with _imports_lock:
            _imports_running.discard(scene_key)


def start_imports(runtime, scene_keys):
    """Runs each queued row's import in its own thread.

    The import must not be a Stash job: the queue is serial, so a job that
    waits for the scan it just queued would deadlock at the wait (the scan
    stays `READY` behind it). A thread leaves the queue free to do the scan.
    """
    for scene_key in scene_keys:
        with _imports_lock:
            if scene_key in _imports_running:
                continue
            _imports_running.add(scene_key)
        threading.Thread(
            target=_import_one,
            args=(runtime, scene_key),
            daemon=True,
            name="import {}".format(scene_key),
        ).start()


def poll_downloads(runtime):
    """Refresh the download ledger; returns whether anything is still moving.

    A failed read is the caller's to retry: an exception leaves the rows as
    they are, and the loop backs off.
    """
    from backend.entry.context import Ctx
    from backend.services import downloads_poll
    from backend.store import db, schema
    from backend.store import downloads as ledger

    fragment = {
        "server_connection": runtime.get("connection") or {},
        "args": {"mode": "store", "op": "sync.daemon", "payload": {}},
    }
    ctx = Ctx(fragment, runtime["plugin_dir"])
    conn = db.connect(db.db_path(runtime["plugin_dir"]))
    try:
        schema.ensure_schema(conn)
        # A canceled import never writes its row back, and an `importing` row
        # is not one of the watched statuses — this has to run before the
        # early return, or nothing would ever hand the row to the reader again.
        downloads_poll.unstick_imports(conn)
        rows = ledger.listing(conn)
        moving = False
        # The settings read is a Stash call: skip it (and every provider) when
        # the ledger has nothing to watch.
        if any(row["status"] in downloads_poll.WATCHED for row in rows):
            moving = downloads_poll.refresh(
                conn, ctx.stash.config(), ctx.stash
            )
            # The refresh may have queued an import (automatic import).
            rows = ledger.listing(conn)
        queued = [
            row["scene_key"]
            for row in rows
            if row["status"] == "importing"
        ]
    finally:
        conn.close()
    # Imports run while the loop sleeps: their progress is the row's status,
    # and nothing else has to be polled for them.
    start_imports(runtime, queued)
    return moving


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
    last_download = None
    download_gap = DOWNLOAD_IDLE_SECONDS
    from backend.services.downloads_poll import take_wake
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
        # Only a runtime with a Stash connection can read the downloader
        # settings; without one there is nothing to poll. A push wakes the
        # loop so its first progress does not wait for the idle gap.
        woken = runtime.get("connection") and take_wake(plugin_dir)
        if runtime.get("connection") and (
            woken or last_download is None or now - last_download >= download_gap
        ):
            try:
                active = poll_downloads(runtime)
                download_gap = (
                    DOWNLOAD_ACTIVE_SECONDS if active else DOWNLOAD_IDLE_SECONDS
                )
            except Exception:  # a provider down is not a dead worker
                traceback.print_exc()
                download_gap = DOWNLOAD_ERROR_SECONDS
            last_download = now
        sleep(slice_seconds)
    return 0


if __name__ == "__main__":
    sys.exit(run(sys.argv[1] if len(sys.argv) > 1 else ""))
