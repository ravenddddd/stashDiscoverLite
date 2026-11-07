"""The one op registry.

A handler takes `(conn, payload, plugin_dir)` and returns the object the
frontend receives. Registering them in a dict rather than an if-chain means
the full surface is one readable list, and a test can assert that every op the
frontend calls is in it.
"""

from ..store import catalog, db, decisions, images, jobs, ranks, schema, shots, sync
from . import box_scene, sync_daemon, sync_run

OPS = {
    "load": decisions.load,
    "patch": decisions.patch,
    "catalog.upsert": catalog.upsert,
    "catalog.query": catalog.query,
    "catalog.films": catalog.films,
    "catalog.scene": catalog.scene,
    "catalog.performer": catalog.performer,
    "catalog.remove": catalog.remove,
    "catalog.clear": catalog.clear,
    "decisions.set": decisions.set_op,
    "decisions.clear": decisions.clear_op,
    "decisions.list": decisions.list_op,
    "subscriptions.set": decisions.set_subscription,
    "subscriptions.clear": decisions.clear_subscription,
    "subscriptions.list": decisions.list_subscriptions,
    "catalog.replace_owned": catalog.replace_owned,
    "shots.fetch": shots.fetch,
    "image.ensure": images.ensure,
    "image.reconcile": images.reconcile,
    "ranks.capture": ranks.capture,
    "ranks.latest": ranks.latest,
    "ranks.films": ranks.films,
    "ranks.performers": ranks.performers,
    "box.refresh_scene": box_scene.refresh_scene,
    "sync.run": sync_run.run,
    "sync.tick": sync_run.tick,
    "sync.refresh": sync_run.refresh,
    "sync.enqueue": jobs.enqueue_op,
    "sync.jobs": jobs.list_jobs,
    "sync.reset": jobs.cancel_running,
    "sync.daemon": sync_daemon.action,
    "sync.targets": sync.targets,
    "sync.next": sync.next_target,
    "sync.status": sync.status,
    "sync.report": sync.report,
}


def run(op, payload, plugin_dir, stash=None):
    """Entry point used by the mode dispatcher.

    Raises on an unknown op or an unreadable database; `backend.main` turns the
    exception into the single `{"error": ...}` line on stdout.
    """
    op = (op or "load").strip().lower()
    payload = payload if isinstance(payload, dict) else {}

    conn = db.connect(db.db_path(plugin_dir))
    try:
        schema.ensure_schema(conn)
        handler = OPS.get(op)
        if handler is None:
            raise ValueError("unknown store op: {}".format(op))
        if op in ("sync.run", "sync.tick", "sync.refresh", "sync.daemon"):
            # These two talk to Stash themselves: the pass reads its
            # configuration and library, the daemon resolves an API key for a
            # process that will outlive this one.
            return handler(conn, payload, plugin_dir, stash=stash)
        return handler(conn, payload, plugin_dir)
    finally:
        conn.close()
