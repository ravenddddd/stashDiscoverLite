"""Push a magnet or a .torrent URL to the configured downloader.

The push is also where a scene enters the download ledger: the payload names
the scene, the torrent gets a folder of its own under the provider's default
save path, and the row records what the client answered. A scene with a live
row is locked — one download at a time — and a retry overwrites the row.
"""

import os

from ..core import protocol
from ..core.errors import PluginError
from ..core.settings import downloader_enabled, downloader_url
from ..services import downloader, downloads_poll
from ..store import db, downloads, fields, schema


def _scene_key(ctx):
    endpoint = protocol.safe_text(ctx.arg("endpoint", "")).strip()
    scene_id = protocol.safe_text(ctx.arg("scene_id", "")).strip()
    if not endpoint or not scene_id:
        return "", ""
    return fields.stash_key(endpoint, scene_id), scene_id


def run(ctx):
    cfg = ctx.config
    dl_url = downloader_url(cfg)

    # The settings switch comes before "configured": an off downloader is a
    # choice, not a misconfiguration.
    if not downloader_enabled(cfg):
        raise PluginError("downloader.disabled")
    if not dl_url:
        raise PluginError("downloader.notConfigured")

    # Many Jackett indexers return only a .torrent URL (the result carries no
    # magnet). qBittorrent accepts both in its `urls` field, so either works.
    magnet = protocol.safe_text(ctx.arg("magnet", ""))
    link = protocol.safe_text(ctx.arg("link", ""))
    savepath = protocol.safe_text(ctx.arg("savepath", ""))
    source = (magnet or "").strip() or (link or "").strip()
    if not source:
        raise PluginError("push.noSource")
    if not (
        source.startswith("magnet:")
        or source.startswith("http://")
        or source.startswith("https://")
    ):
        raise PluginError("push.unsupportedURL")

    title = protocol.safe_text(ctx.arg("title", "")).strip()
    code = protocol.safe_text(ctx.arg("code", "")).strip()
    scene_key, scene_id = _scene_key(ctx)

    conn = None
    if scene_key:
        conn = db.connect(db.db_path(ctx.plugin_dir))
        try:
            schema.ensure_schema(conn)
            locked = downloads.active(conn, scene_key)
            if locked:
                raise PluginError(
                    "push.alreadyDownloading", status=locked["status"]
                )
        except PluginError:
            conn.close()
            raise
        except Exception:
            conn.close()
            conn = None

    try:
        # One folder per scene: it is the identity the ledger can match on
        # when the client reports no hash, and the path the import step scans.
        folder = ""
        if scene_key:
            base = savepath.strip() or downloader.default_save_path(cfg)
            if base:
                folder = os.path.join(
                    base, downloader.scene_folder(code or scene_id)
                )

        result = downloader.push(cfg, source, folder)
        result = result if isinstance(result, dict) else {}
        torrent_hash = str(result.get("hash") or "").strip() or (
            downloader.torrent_hash_from_source(source)
        )
        torrent_id = str(result.get("id") or "").strip()
        status = "downloading" if torrent_hash else "untracked"

        if conn is not None:
            downloads_poll.wake(ctx.plugin_dir)
            downloads.record(
                conn,
                scene_key,
                downloader.name(cfg),
                source,
                title,
                folder,
                torrent_hash,
                torrent_id,
                status,
            )
        return {
            "mode": "push_download",
            "ok": True,
            "downloader": downloader.display_name(cfg),
            "message": "Pushed to downloader",
            "tracked": bool(torrent_hash),
            "torrent_hash": torrent_hash,
            "status": status,
        }
    finally:
        if conn is not None:
            conn.close()
