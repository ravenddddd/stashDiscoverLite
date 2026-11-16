"""Start, stop and inspect the two resident workers.

`sync` is not a crawler: every tick it asks Stash to run the `Sync` plugin task,
and Stash's JobManager does the work. That keeps one execution path (a job), one
progress display and one cancel button, and means a long crawl can never block a
plugin operation. `media` polls the downloader and runs the imports.

The process shape is one detached Python process per role — a runtime file, a
pid file and a control file each — because Stash runs a plugin process only
while an operation is in flight, and something has to be alive between them.
The two files' names differ, so a status read can never take the other role's
process for its own.
"""

import json
import os
import subprocess
import sys
import time

from ..store import db, sync_state

MANIFEST = "stashDiscoverLite.yml"
DEFAULT_INTERVAL = 300

ROLE_SYNC = "sync"
ROLE_MEDIA = "media"

# One file set per role. The legacy single process used `sync-daemon.*`; the
# names changed with the split so its pid file is never read as either role's.
FILES = {
    ROLE_SYNC: {
        "pid": "daemon-sync.json",
        "control": "daemon-sync.stop",
        "runtime": "daemon-sync.runtime.json",
        "log": "daemon-sync.log",
        "heartbeat": sync_state.HEARTBEAT_SYNC,
    },
    ROLE_MEDIA: {
        "pid": "daemon-media.json",
        "control": "daemon-media.stop",
        "runtime": "daemon-media.runtime.json",
        "log": "daemon-media.log",
        "heartbeat": sync_state.HEARTBEAT_MEDIA,
    },
}

# The sync role's names, kept as module names because the helpers default to
# them (and the tests read them).
PID_FILE = FILES[ROLE_SYNC]["pid"]
LOG_FILE = FILES[ROLE_SYNC]["log"]


def _files(role):
    return FILES.get(role) or FILES[ROLE_SYNC]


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


def _read_pid(plugin_dir, name=None):
    try:
        with open(
            _path(plugin_dir, name or PID_FILE), "r", encoding="utf-8"
        ) as handle:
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


def _log_tail(plugin_dir, name=None, limit=1500):
    """The last lines of one worker's log, so a failure is visible in the UI."""
    try:
        with open(_path(plugin_dir, name or LOG_FILE), "rb") as handle:
            handle.seek(0, os.SEEK_END)
            size = handle.tell()
            handle.seek(max(0, size - limit))
            return handle.read().decode("utf-8", errors="replace")
    except OSError:
        return ""


def status(conn=None, plugin_dir=None, _payload=None, role=ROLE_SYNC):
    files = _files(role)
    info = _read_pid(plugin_dir, files["pid"]) or {}
    pid = info.get("pid")
    alive = _pid_alive(pid)
    version = _version(plugin_dir)
    beat = (
        sync_state.get(conn, files["heartbeat"]) if conn is not None else 0
    )
    return {
        "role": role,
        "running": alive,
        "pid": pid if alive else None,
        "version": info.get("version") or "",
        "plugin_version": version,
        "version_matches": (info.get("version") or version) == version,
        "heartbeat_at": beat,
        "heartbeat_age_ms": (db.now_ms() - beat) if beat else None,
        "started_at": info.get("started_at"),
        "log_tail": _log_tail(plugin_dir, files["log"]) if alive else "",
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


def start(conn, payload, plugin_dir, stash=None, role=ROLE_SYNC):
    files = _files(role)
    current = status(conn, plugin_dir, None, role)
    if current["running"]:
        return {**current, "message": "already running"}

    api_key = _api_key(stash)
    version = _version(plugin_dir)
    interval = payload.get("interval_seconds")
    if not isinstance(interval, int) or interval <= 0:
        interval = DEFAULT_INTERVAL
    runtime_path = _path(plugin_dir, files["runtime"])
    control_path = _path(plugin_dir, files["control"])
    for stale in (control_path, _path(plugin_dir, files["pid"])):
        try:
            os.unlink(stale)
        except OSError:
            pass
    runtime = {
        "role": role,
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

    pid = _launch(plugin_dir, runtime_path, _path(plugin_dir, files["log"]))
    record = {"pid": pid, "version": version, "started_at": db.now_ms(),
              "api_key": bool(api_key)}
    with open(_path(plugin_dir, files["pid"]), "w", encoding="utf-8") as handle:
        json.dump(record, handle)
    try:
        os.chmod(_path(plugin_dir, files["pid"]), 0o600)
    except OSError:
        pass
    # Give the child a moment to show up in the heartbeats.
    for _ in range(20):
        time.sleep(0.1)
        state = status(conn, plugin_dir, None, role)
        age = state["heartbeat_age_ms"]
        if age is not None and age < 5000:
            return {**state, "message": "started", "api_key": bool(api_key)}
    return {**status(conn, plugin_dir, None, role), "message": "started",
            "api_key": bool(api_key)}


def stop(conn, payload, plugin_dir, role=ROLE_SYNC):
    files = _files(role)
    current = status(conn, plugin_dir, None, role)
    control_path = _path(plugin_dir, files["control"])
    if not current["running"]:
        for stale in (control_path, _path(plugin_dir, files["pid"])):
            try:
                os.unlink(stale)
            except OSError:
                pass
        return {**status(conn, plugin_dir, None, role), "message": "not running"}
    with open(control_path, "w", encoding="utf-8") as handle:
        handle.write("stop\n")
    # The worker checks the control file every few seconds; give it time, and
    # keep the file until it is really gone.
    for _ in range(300):
        time.sleep(0.1)
        if not _pid_alive(current["pid"]):
            break
    if _pid_alive(current["pid"]):
        return {**status(conn, plugin_dir, None, role), "message": "stopping"}
    for stale in (control_path, _path(plugin_dir, files["pid"])):
        try:
            os.unlink(stale)
        except OSError:
            pass
    return {**status(conn, plugin_dir, None, role), "message": "stopped"}


def _sync_wanted(stash):
    """Whether the reader's one setting wants the sync process alive."""
    cfg = stash.config() if stash is not None else {}
    # One setting governs both the process and its work: unattended sync on
    # means a page load keeps the scheduler alive; off means no process is
    # started. The page-open due check is separate (see ops/store.py).
    wanted = cfg.get("syncEnabled", True)
    return (
        wanted
        if isinstance(wanted, bool)
        else str(wanted).strip().lower() not in ("false", "0", "no", "off")
    )


def action(conn, payload, plugin_dir, stash=None):
    """The sync role: `ensure` starts only when the setting asks for it."""
    what = str(payload.get("action") or "status").strip().lower()
    if what == "start":
        return start(conn, payload, plugin_dir, stash)
    if what == "stop":
        return stop(conn, payload, plugin_dir)
    if what == "ensure":
        if not _sync_wanted(stash):
            return status(conn, plugin_dir)
        return start(conn, payload, plugin_dir, stash)
    return status(conn, plugin_dir)


def media_action(conn, payload, plugin_dir, stash=None):
    """The media role: no setting gates it, so `ensure` always starts.

    A pushed download's progress and a manual import both need this worker;
    `autoScan` only decides whether a finished row is queued by itself. The
    process therefore outlives every switch on the settings page.
    """
    what = str(payload.get("action") or "status").strip().lower()
    if what == "stop":
        return stop(conn, payload, plugin_dir, ROLE_MEDIA)
    if what in ("start", "ensure"):
        return start(conn, payload, plugin_dir, stash, role=ROLE_MEDIA)
    return status(conn, plugin_dir, None, ROLE_MEDIA)
