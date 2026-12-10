"""The ownership mirror: the library's stash-box links, as `owned_keys`.

Rebuilt by the missing-only reads; the write is a diff, so an unchanged
library does not journal.
"""

def refresh_owned(conn, keys):
    """Make the library mirror match `keys`.

    `keys` are `<endpoint>:<box scene id>` strings; the library's own codes no
    longer participate (v20: owned means "this source's link is in the
    library"). The write is a diff, not a rewrite: the mirror is rebuilt on
    every missing read, and deleting/reinserting tens of thousands of
    unchanged rows each time would be both slow and needlessly journaled.
    """
    cleaned = []
    seen = set()
    for key in keys:
        if not isinstance(key, str):
            continue
        value = key.strip().lower()
        if value and value not in seen:
            seen.add(value)
            cleaned.append(value)
    existing = {
        row[0] for row in conn.execute("SELECT key FROM owned_keys")
    }
    wanted = set(cleaned)
    removed = existing - wanted
    added = wanted - existing
    if removed or added:
        with conn:
            if removed:
                conn.executemany(
                    "DELETE FROM owned_keys WHERE key=?", [(k,) for k in removed]
                )
            if added:
                conn.executemany(
                    "INSERT OR IGNORE INTO owned_keys(key) VALUES(?)",
                    [(k,) for k in added],
                )
    return {"count": len(wanted), "added": len(added), "removed": len(removed)}


def replace_owned(conn, payload, _plugin_dir=None):
    keys = payload.get("keys")
    if not isinstance(keys, list):
        raise ValueError("catalog.replace_owned needs a keys list")
    return refresh_owned(conn, keys)


# The three entity kinds the filter dialog picks from: the link table (if
# any), how it meets the scene, the table that carries the name, the id
# column, and the alias column the search reads.
