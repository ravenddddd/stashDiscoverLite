"""Pause, resume or remove one download on the client that holds it.

The downloads page's quick buttons land here. The row names the provider it
was pushed to, and that provider's own keys are used — the currently selected
downloader may be another one (rows keep polling where they were made).

A closed client is an error, not a ledger change: only a `remove` clears the
row, and only after the client accepted it. The page flips the button at once
and the heartbeat's next poll corrects the state.
"""

from ..core import protocol
from ..core.errors import PluginError
from ..services import downloader
from ..store import db, downloads, schema

ACTIONS = ("pause", "resume", "remove")

def run(ctx):
    scene_key = protocol.safe_text(ctx.arg("scene_key", "")).strip()
    action = protocol.safe_text(ctx.arg("action", "")).strip().lower()
    if not scene_key:
        raise ValueError("scene_key is required")
    if action not in ACTIONS:
        raise ValueError("unknown download action: {}".format(action))
    delete_files = ctx.raw_arg("delete_files", False) is True

    conn = db.connect(db.db_path(ctx.plugin_dir))
    try:
        schema.ensure_schema(conn)
        row = downloads.get(conn, scene_key)
        if row is None:
            raise PluginError("downloads.actionMissing")

        provider = str(row["provider"] or "").strip().lower()
        module = downloader.provider_module(provider)
        endpoint = downloader.provider_endpoint(ctx.config, provider)
        if module is None or endpoint is None:
            raise PluginError(
                "downloads.actionUnconfigured", provider=provider or "?"
            )
        torrent = str(row["torrent_hash"] or row["torrent_id"] or "").strip()
        if not torrent:
            raise PluginError("downloads.actionUntracked")
        token = downloader.provider_token(ctx.config, provider)

        if action == "remove" and row["status"] == "importing":
            raise PluginError("downloads.actionImporting")
        if action == "remove":
            downloader.with_token(
                module.remove,
                *endpoint,
                [torrent],
                delete_files=delete_files,
                token=token,
            )
            downloads.clear(conn, scene_key)
            return {"action": action, "removed": True}

        downloader.with_token(
            getattr(module, action), *endpoint, [torrent], token=token
        )
        downloads.update(
            conn,
            scene_key,
            {
                "state": (
                    downloader.paused_state(provider)
                    if action == "pause"
                    else ""
                ),
                "checked_at": db.now_ms(),
            },
        )
        return {"action": action, "row": downloads.get(conn, scene_key)}
    finally:
        conn.close()
