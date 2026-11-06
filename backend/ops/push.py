"""Push a magnet or a .torrent URL to the configured downloader."""

from .. import protocol
from ..errors import PluginError
from ..services import qbittorrent


def run(ctx):
    cfg = ctx.config
    dl_type = (cfg.get("downloaderType") or "qbittorrent").strip().lower()
    dl_url = (cfg.get("downloaderUrl") or "").strip().rstrip("/")
    dl_user = (cfg.get("downloaderUsername") or "").strip()
    dl_pass = (cfg.get("downloaderPassword") or "").strip()

    if not dl_url:
        raise PluginError(
            "下载器地址未填写。",
            "Downloader URL not configured.",
            code="downloader_not_configured",
        )

    # Many Jackett indexers return only a .torrent URL (the result carries no
    # magnet). qBittorrent accepts both in its `urls` field, so either works.
    magnet = protocol.safe_text(ctx.arg("magnet", ""))
    link = protocol.safe_text(ctx.arg("link", ""))
    savepath = protocol.safe_text(ctx.arg("savepath", ""))
    source = (magnet or "").strip() or (link or "").strip()
    if not source:
        raise PluginError(
            "没有拿到磁力链接或种子地址。",
            "No magnet link or torrent URL provided.",
            code="no_source",
        )
    if not (
        source.startswith("magnet:")
        or source.startswith("http://")
        or source.startswith("https://")
    ):
        raise PluginError(
            "下载地址格式不支持。", "Unsupported download URL.", code="bad_source"
        )

    if dl_type != "qbittorrent":
        raise PluginError(
            f"暂不支持下载器类型 {dl_type}，目前只支持 qBittorrent。",
            f"Unsupported downloader type: {dl_type}. "
            "Currently only qbittorrent is supported.",
            code="downloader_unsupported",
        )

    qbittorrent.push(dl_url, dl_user, dl_pass, source, savepath)
    return {
        "mode": "push_download",
        "ok": True,
        "message": "Pushed to downloader",
    }
