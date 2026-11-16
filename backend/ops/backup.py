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

from ..store import backups, db

# File ledgers, not data: their rows point at files outside the backup.
CACHE_TABLES = ("image_files", "shot_files", "trailer_files")
PLUGIN_ID = "stashDiscoverLite"


def create(conn, payload=None, plugin_dir=None):
    """Snapshot the database into `assets/`; answers the URL to download it."""
    if not plugin_dir:
        raise ValueError("backup.create needs the plugin directory")
    token = backups.new_token()
    path = backups.path_for(plugin_dir, token)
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
    name = os.path.basename(path)
    return {
        "token": token,
        "file": name,
        "url": "/plugin/{}/assets/{}".format(PLUGIN_ID, name),
        "bytes": int(os.path.getsize(path)),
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
