"""Start, stop and inspect the resident heartbeat.

The heartbeat is not a worker: every tick it asks Stash to run the `Sync`
plugin task, and Stash's JobManager does the work. That keeps one execution
path (a job), one progress display and one cancel button, and means a long
crawl can never block a plugin operation.

The process shape is the same as before — a detached Python process, a runtime
file, a pid file and a control file — because Stash runs a plugin process only
while an operation is in flight, and something has to be alive between them.
"""

import json
import os
import subprocess
import sys
import time

from ..store import db, sync_state

MANIFEST = "stashDiscoverLite.yml"
PID_FILE = "sync-daemon.json"
CONTROL_FILE = "sync-daemon.stop"
RUNTIME_FILE = "sync-daemon.runtime.json"
LOG_FILE = "sync-daemon.log"
DEFAULT_INTERVAL = 300
HEARTBEAT_KEY = "heartbeat"


def _data_dir(plugin_dir):
    path = os.path.join(plugin_dir, "data")
    os.makedirs(path, exist_ok=True)
    return path


def _path(plugin_dir, name):
    return os.path.join(_data_dir(plugin_dir), name)


def _version(plugin_dir):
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


def _pid_alive(pid):
    if not isinstance(pid, int) or pid <= 0:
        return False
    try:
        if sys.platform == "win32":
            # A Windows pid probe must not signal the process.
            import ctypes

            handle = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)
            if not handle:
                return False
            ctypes.windll.kernel32.CloseHandle(handle)
            return True
        os.kill(pid, 0)
    except Exception:
        return False
    # A process that exited but was not reaped still answers `kill(pid, 0)`;
    # on Linux its state says so, and treating a zombie as running would keep
    # the pid file forever and block every restart.
    try:
        with open("/proc/{}/stat".format(pid), "r", encoding="utf-8") as handle:
            fields = handle.read().split()
        if len(fields) > 2 and fields[2] == "Z":
            return False
    except OSError:
        pass  # no procfs (macOS, Windows): the signal probe is the answer
    return True


def _read_pid(plugin_dir):
    try:
        with open(_path(plugin_dir, PID_FILE), "r", encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return None


def _api_key(stash):
    """A long-lived key for the detached process, if the instance has one.

    The session cookie a plugin process is handed dies with Stash, so a worker
    that outlives it needs the API key instead. Empty is a valid answer: an
    instance without authentication accepts local requests as they are.
    """
    if stash is None:
        return ""
    try:
        data = stash.graphql("query{configuration{general{apiKey}}}")
        return str(
            ((data.get("configuration") or {}).get("general") or {}).get(
                "apiKey"
            )
            or ""
        ).strip()
    except Exception:
        return ""


def _connection(stash, api_key):
    """What the heartbeat needs to reach Stash after the parent is gone."""
    if stash is None:
        return {}
    return {
        "scheme": getattr(stash, "_scheme", "http"),
        "host": getattr(stash, "_host", "127.0.0.1"),
        "port": getattr(stash, "_port", 9999),
        "ApiKey": api_key,
    }


def _log_tail(plugin_dir, limit=1500):
    """The last lines of the heartbeat log, so a failure is visible in the UI."""
    try:
        with open(_path(plugin_dir, LOG_FILE), "rb") as handle:
            handle.seek(0, os.SEEK_END)
            size = handle.tell()
            handle.seek(max(0, size - limit))
            return handle.read().decode("utf-8", errors="replace")
    except OSError:
        return ""


def status(conn=None, plugin_dir=None, _payload=None):
    info = _read_pid(plugin_dir) or {}
    pid = info.get("pid")
    alive = _pid_alive(pid)
    version = _version(plugin_dir)
    beat = sync_state.get(conn, HEARTBEAT_KEY) if conn is not None else 0
    return {
        "running": alive,
        "pid": pid if alive else None,
        "version": info.get("version") or "",
        "plugin_version": version,
        "version_matches": (info.get("version") or version) == version,
        "heartbeat_at": beat,
        "heartbeat_age_ms": (db.now_ms() - beat) if beat else None,
        "started_at": info.get("started_at"),
        "log_tail": _log_tail(plugin_dir) if alive else "",
    }


def _launch(plugin_dir, runtime_path, log_path):
    options = {}
    if sys.platform == "win32":
        detached = getattr(subprocess, "DETACHED_PROCESS", 0x00000008)
        group = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)
        options["creationflags"] = detached | group
    else:
        options["start_new_session"] = True
    log = open(log_path, "ab", buffering=0)
    try:
        process = subprocess.Popen(
            [sys.executable, os.path.join(plugin_dir, "backend", "entry", "daemon.py"),
             runtime_path],
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=log,
            close_fds=True,
            cwd=plugin_dir,
            **options,
        )
    finally:
        log.close()
    return process.pid


def start(conn, payload, plugin_dir, stash=None):
    current = status(conn, plugin_dir)
    if current["running"]:
        return {**current, "message": "already running"}

    api_key = _api_key(stash)
    version = _version(plugin_dir)
    interval = payload.get("interval_seconds")
    if not isinstance(interval, int) or interval <= 0:
        interval = DEFAULT_INTERVAL
    runtime_path = _path(plugin_dir, RUNTIME_FILE)
    control_path = _path(plugin_dir, CONTROL_FILE)
    for stale in (control_path, _path(plugin_dir, PID_FILE)):
        try:
            os.unlink(stale)
        except OSError:
            pass
    runtime = {
        "plugin_dir": plugin_dir,
        "version": version,
        "interval_seconds": interval,
        "control": control_path,
        "connection": _connection(stash, api_key),
    }
    with open(runtime_path, "w", encoding="utf-8") as handle:
        json.dump(runtime, handle)
    try:
        os.chmod(runtime_path, 0o600)  # the file may hold an API key
    except OSError:
        pass

    pid = _launch(plugin_dir, runtime_path, _path(plugin_dir, LOG_FILE))
    record = {"pid": pid, "version": version, "started_at": db.now_ms(),
              "api_key": bool(api_key)}
    with open(_path(plugin_dir, PID_FILE), "w", encoding="utf-8") as handle:
        json.dump(record, handle)
    try:
        os.chmod(_path(plugin_dir, PID_FILE), 0o600)
    except OSError:
        pass
    # Give the child a moment to show up in the heartbeats.
    for _ in range(20):
        time.sleep(0.1)
        state = status(conn, plugin_dir)
        age = state["heartbeat_age_ms"]
        if age is not None and age < 5000:
            return {**state, "message": "started", "api_key": bool(api_key)}
    return {**status(conn, plugin_dir), "message": "started",
            "api_key": bool(api_key)}


def stop(conn, payload, plugin_dir):
    current = status(conn, plugin_dir)
    control_path = _path(plugin_dir, CONTROL_FILE)
    if not current["running"]:
        for stale in (control_path, _path(plugin_dir, PID_FILE)):
            try:
                os.unlink(stale)
            except OSError:
                pass
        return {**status(conn, plugin_dir), "message": "not running"}
    with open(control_path, "w", encoding="utf-8") as handle:
        handle.write("stop\n")
    # The heartbeat checks the control file every few seconds; give it time,
    # and keep the file until it is really gone.
    for _ in range(300):
        time.sleep(0.1)
        if not _pid_alive(current["pid"]):
            break
    if _pid_alive(current["pid"]):
        return {**status(conn, plugin_dir), "message": "stopping"}
    for stale in (control_path, _path(plugin_dir, PID_FILE)):
        try:
            os.unlink(stale)
        except OSError:
            pass
    return {**status(conn, plugin_dir), "message": "stopped"}


def action(conn, payload, plugin_dir, stash=None):
    """`ensure` starts only when the setting asks for it; start/stop are direct."""
    what = str(payload.get("action") or "status").strip().lower()
    if what == "start":
        return start(conn, payload, plugin_dir, stash)
    if what == "stop":
        return stop(conn, payload, plugin_dir)
    if what == "ensure":
        cfg = stash.config() if stash is not None else {}
        # One setting governs both the process and its work: unattended sync
        # on means a page load keeps the heartbeat alive; off means no process
        # is started. The page-open due check is separate (see ops/store.py).
        wanted = cfg.get("syncEnabled", True)
        enabled = (
            wanted
            if isinstance(wanted, bool)
            else str(wanted).strip().lower() not in ("false", "0", "no", "off")
        )
        if not enabled:
            return status(conn, plugin_dir)
        return start(conn, payload, plugin_dir, stash)
    return status(conn, plugin_dir)
