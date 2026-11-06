"""The plugin's server half.

Stash runs `stashDiscoverRavend.py` once per `runPluginOperation` call: a fresh
process reads one JSON fragment from stdin, writes one JSON line to stdout and
exits. There is no daemon, no shared connection and no lifecycle, so this
package stays a plain stdlib module tree rather than a service.

Layers, top to bottom:

    main        mode dispatch; the only writer of the result line
    ops         one module per mode; reads the input, calls services
    services    Jackett, qBittorrent, r18 and image downloads (network only)
    store       the plugin's own SQLite database (SQL only)
    support     protocol, errors, messages, logging, http

Two rules keep the layers apart: a handler returns a value or raises
`PluginError` (it never prints), and nothing below `ops` knows about the
frontend's args. The backend holds no human text: messages travel as
`{"code", "params"}` and the frontend's catalogs own the four languages.
"""

PLUGIN_ID = "stashDiscover-ravend"
