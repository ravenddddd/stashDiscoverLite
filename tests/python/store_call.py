"""One store call for the tests: open, ensure the schema, run, close.

The test classes own their temporary directory and their own SQL; this only
removes the connection boilerplate every direct store call shares.
"""

from backend.store import db, schema


def call(plugin_dir, fn, *args, **kwargs):
    conn = db.connect(db.db_path(plugin_dir))
    try:
        schema.ensure_schema(conn)
        return fn(conn, *args, **kwargs)
    finally:
        conn.close()
