"""Push a magnet or a .torrent URL to the configured downloader."""

from .. import protocol
from ..errors import PluginError
from ..services import downloader
from ..settings import downloader_enabled, downloader_url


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

    downloader.push(cfg, source, savepath)
    return {
        "mode": "push_download",
        "ok": True,
        "downloader": downloader.display_name(cfg),
        "message": "Pushed to downloader",
    }
