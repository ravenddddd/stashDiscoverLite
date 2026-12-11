"""`backup.create` / `backup.cleanup`: the snapshot the settings page downloads.

The file is the plugin's own SQLite database, so putting it back is copying it
over `data/sdl.sqlite3` and reopening Stash. Two things shape it:

- `VACUUM INTO` writes a consistent, single-file copy (no WAL beside it) of a
  database other processes may be writing to.
- The three cache ledgers are emptied in the copy: the files they name live in
  `assets/cache/` and are not in the backup, so keeping the rows would be a
  list of things that are not there.

Settings and the custom fields are deliberately not in it: settings live in
Stash's `config.yml` and the fields in Stash's own database, which Stash's own
backup already covers.
"""

import os
import re
import sqlite3
import time
from pathlib import Path

from .. import PLUGIN_ID
from ..core.daemon_files import ROLE_MEDIA, ROLE_SYNC
from ..core.errors import PluginError
from ..store import backups, db, schema
from ..store.cache import images, shot_cache, trailers
from . import daemons

# File ledgers, not data: their rows point at files outside the backup.
CACHE_TABLES = ("image_files", "shot_files", "trailer_files")

SNAPSHOT_SUFFIX = ".sqlite"
PREIMPORT_PREFIX = "{}-preimport-".format(PLUGIN_ID)
_NAME = re.compile(
    r"^{}-(preimport-)?(\d{{8}}-\d{{6}})\.sqlite$".format(re.escape(PLUGIN_ID))
)
# Jobs that write this database. `Request` tasks only ask a source, and the
# page can be mid-search while the reader imports.
BLOCKING_TASKS = ("Sync", "Scan", "Trailer")
TASK_DESCRIPTION = "Running plugin task: "
# A download the ledger is still moving; a restore forgets it.
ACTIVE_STATUSES = (
    "downloading",
    "importing",
    "untracked",
    "requested",
    "searching",
    "import_pending",
    "waiting_release",
)


def _snapshot_name():
    return "{}-{}{}".format(
        PLUGIN_ID, time.strftime("%Y%m%d-%H%M%S"), SNAPSHOT_SUFFIX
    )


def _parse_name(name):
    """`(kind, at_ms)` for an export or pre-import snapshot, else None."""
    match = _NAME.match(str(name or ""))
    if not match:
        return None
    try:
        at = int(time.mktime(time.strptime(match.group(2), "%Y%m%d-%H%M%S")) * 1000)
    except ValueError:
        return None
    return ("preimport" if match.group(1) else "export"), at


def _uri(path):
    """A read-only, immutable SQLite URI: no locks, no `-wal`/`-shm`."""

    return Path(path).resolve().as_uri() + "?mode=ro&immutable=1"


def _probe(path, integrity=False):
    """`(schema version, reason)`; reason is None when the file can describe
    itself as one of our databases and is not newer than this build."""
    try:
        with open(path, "rb") as handle:
            if handle.read(16) != b"SQLite format 3\0":
                return None, "not-sqlite"
    except OSError:
        return None, "unreadable"
    try:
        conn = sqlite3.connect(_uri(path), uri=True)
    except sqlite3.Error:
        return None, "unreadable"
    try:
        version = int(conn.execute("PRAGMA user_version").fetchone()[0])
        if version > schema.SCHEMA_VERSION:
            return version, "too-new"
        if not conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='scenes'"
        ).fetchone():
            return version, "not-our-db"
        if integrity:
            row = conn.execute("PRAGMA integrity_check").fetchone()
            if not row or str(row[0]).strip().lower() != "ok":
                return version, "integrity"
        return version, None
    except sqlite3.Error:
        return None, "unreadable"
    finally:
        conn.close()


def _resolve(directory, name):
    """The snapshot file inside `directory`, or the reason there is none."""
    wanted = str(name or "").strip()
    if not wanted or os.path.basename(wanted) != wanted:
        raise PluginError("backup.fileInvalid")
    root = os.path.realpath(directory)
    path = os.path.realpath(os.path.join(directory, wanted))
    if os.path.dirname(path) != root:
        raise PluginError("backup.fileInvalid")
    if not os.path.isfile(path):
        raise PluginError("backup.fileMissing")
    return path


def _blocking_task(stash):
    """The running plugin task that writes the database, or ""."""
    if stash is None:
        return ""
    try:
        jobs = stash.job_queue()
    except Exception:  # noqa: BLE001 - an unreadable queue is not a reason to fail
        return ""
    for job in jobs or []:
        if str(job.get("status") or "").upper() != "RUNNING":
            continue
        description = str(job.get("description") or "")
        if not description.startswith(TASK_DESCRIPTION):
            continue
        task = description[len(TASK_DESCRIPTION) :].strip()
        if task in BLOCKING_TASKS:
            return task
    return ""


def _active_downloads(conn):
    marks = ",".join("?" for _ in ACTIVE_STATUSES)
    row = conn.execute(
        "SELECT COUNT(*) FROM downloads WHERE status IN ({})".format(marks),
        ACTIVE_STATUSES,
    ).fetchone()
    return int(row[0] or 0)


def _target_dir(stash):
    """Stash's backup directory: the configured one, else beside its database.

    A relative setting is resolved against Stash's working directory, the way
    Stash's own process resolves it.
    """
    if stash is None:
        raise PluginError("backup.noConnection")
    data = stash.graphql(
        "query{configuration{general{backupDirectoryPath databasePath}}"
        " systemStatus{workingDir}}"
    ) or {}
    general = (data.get("configuration") or {}).get("general") or {}
    working = str((data.get("systemStatus") or {}).get("workingDir") or "").strip()
    configured = str(general.get("backupDirectoryPath") or "").strip()
    if configured:
        if os.path.isabs(configured) or not working:
            return configured
        return os.path.join(working, configured)
    database = str(general.get("databasePath") or "").strip()
    if database:
        return os.path.dirname(database)
    raise PluginError("backup.noDirectory")


def target(conn, payload=None, plugin_dir=None, stash=None):
    """Where an export-to-directory would land, or why it cannot.

    An expected failure comes back as its message code, which the dialog
    translates; anything else keeps its text, which a bug report needs.
    """
    try:
        return {"ok": True, "dir": _target_dir(stash)}
    except PluginError as error:
        return {"ok": False, "code": error.code, "dir": ""}
    except Exception as error:  # noqa: BLE001 - the dialog shows the reason
        return {"ok": False, "detail": str(error), "dir": ""}


def _snapshot(conn, path):
    """One consistent copy of the plugin database, cache ledgers emptied."""
    try:
        os.remove(path)
    except OSError:
        pass
    conn.execute("VACUUM INTO ?", (path,))
    copy = db.connect(path)
    try:
        with copy:
            for table in CACHE_TABLES:
                copy.execute("DELETE FROM {}".format(table))
    finally:
        copy.close()
    return int(os.path.getsize(path))


def export(conn, payload=None, plugin_dir=None, stash=None):
    """Write a snapshot into Stash's backup directory; no browser involved."""
    directory = _target_dir(stash)
    os.makedirs(directory, exist_ok=True)
    name = _snapshot_name()
    path = os.path.join(directory, name)
    # The same second is an acceptable overwrite: the name is a moment, not a
    # version, and two clicks in one second are two copies of one state.
    size = _snapshot(conn, path)
    return {"file": name, "path": path, "bytes": size}


def create(conn, payload=None, plugin_dir=None):
    """Snapshot the database into `assets/`; answers the URL to download it."""
    if not plugin_dir:
        raise ValueError("backup.create needs the plugin directory")
    token = backups.new_token()
    path = backups.path_for(plugin_dir, token)
    size = _snapshot(conn, path)
    name = os.path.basename(path)
    return {
        "token": token,
        "file": name,
        "url": "/plugin/{}/assets/{}".format(PLUGIN_ID, name),
        "bytes": size,
        "created_at": db.now_ms(),
    }


def cleanup(conn, payload=None, plugin_dir=None):
    """Delete one snapshot, by token. Unknown or stale tokens are a no-op."""
    payload = payload if isinstance(payload, dict) else {}
    token = str(payload.get("token") or "").strip().lower()
    if not plugin_dir or not backups.is_token(token):
        return {"removed": False}
    path = backups.path_for(plugin_dir, token)
    try:
        os.remove(path)
        return {"removed": True}
    except OSError:
        return {"removed": False}


def list_snapshots(conn, payload=None, plugin_dir=None, stash=None):
    """The snapshots in Stash's backup directory, with what a row can tell.

    Only the cheap header read is done per file (`mode=ro&immutable=1`): the
    schema version, whether it is one of our databases, and whether this build
    can take it. `integrity_check` waits for the restore.
    """
    active = _active_downloads(conn)
    try:
        directory = _target_dir(stash)
    except PluginError as error:
        return {
            "ok": False,
            "code": error.code,
            "dir": "",
            "files": [],
            "active_downloads": active,
        }
    except Exception as error:  # noqa: BLE001 - the dialog shows the reason
        return {
            "ok": False,
            "detail": str(error),
            "dir": "",
            "files": [],
            "active_downloads": active,
        }

    files = []
    try:
        entries = list(os.scandir(directory))
    except OSError:
        entries = []
    for entry in entries:
        parsed = _parse_name(entry.name)
        if parsed is None:
            continue
        try:
            if not entry.is_file():
                continue
            info = entry.stat()
        except OSError:
            continue
        version, reason = _probe(entry.path)
        kind, at = parsed
        files.append(
            {
                "name": entry.name,
                "kind": kind,
                "at": at,
                "bytes": int(info.st_size),
                "modified": int(info.st_mtime * 1000),
                "schema": version,
                "importable": reason is None,
                "reason": reason or "",
            }
        )
    files.sort(key=lambda row: row["modified"], reverse=True)
    return {
        "ok": True,
        "dir": directory,
        "files": files,
        "active_downloads": active,
        "host_schema": schema.SCHEMA_VERSION,
    }


def restore(conn, payload=None, plugin_dir=None, stash=None):
    """Replace this database with one snapshot from the backup directory.

    The copy goes through SQLite's online backup API — the destination is this
    process's connection, not a file swap — after the two resident workers are
    stopped and Stash is not running a task that writes the database. Files
    the restored ledgers do not name are swept from the media caches.
    """
    payload = payload if isinstance(payload, dict) else {}
    directory = _target_dir(stash)
    path = _resolve(directory, payload.get("name"))
    version, reason = _probe(path, integrity=True)
    if reason in ("not-sqlite", "unreadable"):
        raise PluginError("backup.fileInvalid")
    if reason == "not-our-db":
        raise PluginError("backup.notOurDatabase")
    if reason == "too-new":
        raise PluginError(
            "backup.schemaTooNew",
            version=version,
            supported=schema.SCHEMA_VERSION,
        )
    if reason == "integrity":
        raise PluginError("backup.integrity")
    task = _blocking_task(stash)
    if task:
        raise PluginError("backup.taskRunning", task=task)

    stopped = False
    try:
        for role, worker in ((ROLE_SYNC, "sync"), (ROLE_MEDIA, "media")):
            if daemons.stop(conn, {}, plugin_dir, role).get("running"):
                raise PluginError("backup.workerRunning", worker=worker)
        stopped = True

        if payload.get("backup_first") is True:
            preimport = os.path.join(
                directory,
                "{}-preimport-{}{}".format(
                    PLUGIN_ID, time.strftime("%Y%m%d-%H%M%S"), SNAPSHOT_SUFFIX
                ),
            )
            try:
                _snapshot(conn, preimport)
            except Exception as error:  # noqa: BLE001 - nothing may be replaced
                raise PluginError("backup.snapshotFailed") from error

        conn.commit()
        source = sqlite3.connect(_uri(path), uri=True)
        try:
            source.backup(conn)
        finally:
            source.close()
        schema.ensure_schema(conn)
        # The restored ledgers are the truth; files they do not name were
        # written after the backup and would otherwise never be reclaimed.
        images.reconcile(conn, {}, plugin_dir)
        shot_cache.POOL.sweep(conn, plugin_dir, "cache/shots/")
        trailers.POOL.sweep(conn, plugin_dir, "cache/trailers/")
        return {
            "file": os.path.basename(path),
            "schema": version,
            "host_schema": schema.SCHEMA_VERSION,
            "bytes": int(os.path.getsize(path)),
        }
    finally:
        if stopped:
            try:
                daemons.action(conn, {"action": "ensure"}, plugin_dir, stash)
                daemons.media_action(
                    conn, {"action": "ensure"}, plugin_dir, stash
                )
            except Exception:  # noqa: BLE001 - the next page load retries
                pass
