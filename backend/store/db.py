"""The SQLite file and the connection settings it is opened with.

The database lives beside the plugin (`data/sdr.sqlite3`), so it is not part
of Stash's database and nothing here touches Stash's own tables.
"""

import os
import sqlite3
import time


def now_ms():
    return int(time.time() * 1000)


def db_path(plugin_dir):
    """The database file, creating data/ on first use."""
    data_dir = os.path.join(plugin_dir, "data")
    os.makedirs(data_dir, exist_ok=True)
    return os.path.join(data_dir, "sdr.sqlite3")


def connect(path):
    """Open a connection configured the way doc/schema.md specifies.

    `synchronous=FULL` is deliberate: losing the last ignore click to a power
    cut would defeat the point of moving it off the browser.

    `uri=True` is for the read-only ATTACH of Stash's own database (see
    `ops/owned.py`): `file:...?mode=ro` is only treated as a URI when the
    connection has URI processing enabled. Our own path has no `file:`
    prefix, so it is opened as a plain filename exactly as before.
    """
    conn = sqlite3.connect(path, timeout=60.0, uri=True)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=30000")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA synchronous=FULL")
    return conn
