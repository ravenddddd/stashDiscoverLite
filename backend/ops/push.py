"""Push a magnet or a .torrent URL to the configured downloader."""

from .. import protocol
from ..errors import PluginError
from ..services import qbittorrent
from ..settings import downloader_enabled


def run(ctx):
    cfg = ctx.config
    dl_type = (cfg.get("downloaderType") or "qbittorrent").strip().lower()
    dl_url = (cfg.get("downloaderUrl") or "").strip().rstrip("/")
    dl_user = (cfg.get("downloaderUsername") or "").strip()
    dl_pass = (cfg.get("downloaderPassword") or "").strip()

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

    if dl_type != "qbittorrent":
        raise PluginError("downloader.unsupported", type=dl_type)

    qbittorrent.push(dl_url, dl_user, dl_pass, source, savepath)
    return {
        "mode": "push_download",
        "ok": True,
        "message": "Pushed to downloader",
    }
