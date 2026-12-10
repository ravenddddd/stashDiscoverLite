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
import time

from .. import PLUGIN_ID
from ..core.errors import PluginError
from ..store import backups, db

# File ledgers, not data: their rows point at files outside the backup.
CACHE_TABLES = ("image_files", "shot_files", "trailer_files")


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
    name = "{}-{}.sqlite".format(
        PLUGIN_ID, time.strftime("%Y%m%d-%H%M%S")
    )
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
