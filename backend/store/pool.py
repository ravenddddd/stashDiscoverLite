"""The ledger machinery every cache pool shares.

A pool is one table with a row per source URL (`source_url` is the primary
key), a file under `assets/<rel_path>`, a byte count and a status. The budget,
the least-recently-used trim, the statistics card and the clear action are the
same arithmetic in all three pools; only the table name, the default budget
and the columns a row carries differ.

The trim only ever considers `status='ok'` rows, both for the total and for
the rows it deletes. A pool may hold rows that are not files yet — the
trailer pool's `downloading` rows, or a failed download's `error` row — and
evicting those would throw away progress or a backoff the caller still needs.
"""

import os

from . import db

STATUS_OK = "ok"
DAY_MS = 24 * 60 * 60 * 1000


def asset_path(plugin_dir, rel_path):
    """Where a pool's `rel_path` lives: every pool is under assets/."""
    return os.path.join(plugin_dir, "assets", rel_path)


class Pool:
    """One cache table, with the operations every cache repeats."""

    def __init__(self, table, default_mb, content_type=False, progress=False):
        self.table = table
        self.default_mb = default_mb
        # `content_type` is the column the image and shot ledgers keep from
        # the response; `progress` is the trailer pool's total_bytes/error
        # pair, written by the download task.
        self._content_type = content_type
        self._progress = progress

    def budget(self, payload, key="cache_mb"):
        """The byte budget a pool operation was asked for."""
        try:
            mb = int((payload or {}).get(key))
        except (TypeError, ValueError):
            mb = self.default_mb
        return max(16, mb) * 1024 * 1024

    def record(
        self,
        conn,
        url,
        rel_path,
        content_type,
        size,
        status,
        now,
        total_bytes=0,
        error="",
    ):
        """Writes or replaces one row; the caller commits."""
        if self._progress:
            conn.execute(
                "INSERT INTO {table}(source_url, rel_path, bytes,"
                " total_bytes, status, error, fetched_at, accessed_at)"
                " VALUES(?, ?, ?, ?, ?, ?, ?, ?)"
                " ON CONFLICT(source_url) DO UPDATE SET"
                " rel_path=excluded.rel_path, bytes=excluded.bytes,"
                " total_bytes=excluded.total_bytes, status=excluded.status,"
                " error=excluded.error, fetched_at=excluded.fetched_at,"
                " accessed_at=excluded.accessed_at".format(table=self.table),
                (url, rel_path, size, total_bytes, status, error, now, now),
            )
            return
        conn.execute(
            "INSERT INTO {table}(source_url, rel_path, content_type, bytes,"
            " status, fetched_at, accessed_at)"
            " VALUES(?, ?, ?, ?, ?, ?, ?)"
            " ON CONFLICT(source_url) DO UPDATE SET"
            " rel_path=excluded.rel_path, content_type=excluded.content_type,"
            " bytes=excluded.bytes, status=excluded.status,"
            " fetched_at=excluded.fetched_at, accessed_at=excluded.accessed_at"
            .format(table=self.table),
            (url, rel_path, content_type, size, status, now, now),
        )

    def trim(self, conn, plugin_dir, budget, keep=None):
        """Drop least-recently-used ok rows until the pool is under budget.

        Only `ok` rows are counted and deleted: a `downloading` row has no
        file yet and an `error` row carries the backoff, so neither belongs in
        the eviction order.

        `keep` is the set of source URLs the caller just wrote (or answered
        from). They are not evicted in this pass: deleting a file seconds
        after downloading it, and then answering with its path, is how a
        single file larger than the whole budget used to disappear. The
        budget is a soft cap — a pool holding only `keep` rows stays over it
        until the next write needs the room. Returns the number of rows
        removed.
        """
        protected = set(keep or ())
        total = conn.execute(
            "SELECT COALESCE(SUM(bytes), 0) FROM {table}"
            " WHERE status='ok'".format(table=self.table)
        ).fetchone()[0] or 0
        if total <= budget:
            return 0
        target = int(budget * 0.9)
        removed = 0
        for url, rel_path, size in conn.execute(
            "SELECT source_url, rel_path, bytes FROM {table}"
            " WHERE status='ok' ORDER BY accessed_at ASC".format(
                table=self.table
            )
        ).fetchall():
            if total <= target:
                break
            if url in protected:
                continue
            if rel_path:
                try:
                    os.remove(asset_path(plugin_dir, rel_path))
                except OSError:
                    pass
            conn.execute(
                "DELETE FROM {table} WHERE source_url=?".format(
                    table=self.table
                ),
                (url,),
            )
            total -= size
            removed += 1
        return removed

    def present(self, conn, urls):
        """The subset of `urls` whose row is still `ok` after a trim."""
        wanted = [url for url in urls if url]
        if not wanted:
            return set()
        found = set()
        for start in range(0, len(wanted), 500):
            chunk = wanted[start:start + 500]
            marks = ",".join("?" for _ in chunk)
            for (url,) in conn.execute(
                "SELECT source_url FROM {table}"
                " WHERE status='ok' AND source_url IN ({marks})".format(
                    table=self.table, marks=marks
                ),
                chunk,
            ):
                found.add(url)
        return found

    def stats(self, conn, budget_mb=None):
        """The pool as the settings page draws it."""
        try:
            mb = int(budget_mb)
        except (TypeError, ValueError):
            mb = self.default_mb
        budget = max(16, mb) * 1024 * 1024
        now = db.now_ms()
        since = now - DAY_MS
        files, used = conn.execute(
            "SELECT COUNT(*), COALESCE(SUM(bytes), 0) FROM {table}"
            " WHERE status='ok'".format(table=self.table)
        ).fetchone()
        failed = conn.execute(
            "SELECT COUNT(*) FROM {table}"
            " WHERE status='error'".format(table=self.table)
        ).fetchone()[0] or 0
        downloading = conn.execute(
            "SELECT COUNT(*) FROM {table}"
            " WHERE status='downloading'".format(table=self.table)
        ).fetchone()[0] or 0
        fetched, fetched_bytes = conn.execute(
            "SELECT COUNT(*), COALESCE(SUM(bytes), 0) FROM {table}"
            " WHERE fetched_at >= ?".format(table=self.table),
            (since,),
        ).fetchone()
        accessed = conn.execute(
            "SELECT COUNT(*) FROM {table}"
            " WHERE status='ok' AND accessed_at >= ?".format(
                table=self.table
            ),
            (since,),
        ).fetchone()[0] or 0
        oldest = conn.execute(
            "SELECT MIN(accessed_at) FROM {table}"
            " WHERE status='ok'".format(table=self.table)
        ).fetchone()[0]
        newest = conn.execute(
            "SELECT MAX(fetched_at) FROM {table}".format(table=self.table)
        ).fetchone()[0]
        files = int(files or 0)
        used = int(used or 0)
        return {
            "files": files,
            "bytes": used,
            "avg_bytes": int(used / files) if files else 0,
            "failed": int(failed),
            "downloading": int(downloading),
            "budget_bytes": budget,
            "fetched_day": int(fetched or 0),
            "fetched_bytes_day": int(fetched_bytes or 0),
            "accessed_day": int(accessed),
            "oldest_access": int(oldest) if oldest else None,
            "newest_fetch": int(newest) if newest else None,
        }

    def by_status(self, conn):
        """Per-status counts and bytes, busiest first (the image card)."""
        return [
            {
                "status": row[0],
                "files": int(row[1] or 0),
                "bytes": int(row[2] or 0),
            }
            for row in conn.execute(
                "SELECT status, COUNT(*), COALESCE(SUM(bytes), 0)"
                " FROM {table} GROUP BY status ORDER BY 2 DESC".format(
                    table=self.table
                )
            ).fetchall()
        ]

    def clear(self, conn, plugin_dir):
        """Deletes every file and ledger row; returns the row count."""
        rows = conn.execute(
            "SELECT rel_path FROM {table}".format(table=self.table)
        ).fetchall()
        removed = 0
        for (rel_path,) in rows:
            if rel_path and plugin_dir:
                try:
                    os.remove(asset_path(plugin_dir, rel_path))
                    removed += 1
                except OSError:
                    pass
        conn.execute("DELETE FROM {table}".format(table=self.table))
        conn.commit()
        return len(rows)
