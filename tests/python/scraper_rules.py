"""Minimal rule files for the store tests: link matching and media hosts.

The store tests mock the engine's `find`/`trailer_only`; the catalog and the
trailer cache still ask the rules two questions — does a shots rule match, and
which headers does a trailer host want — so the tmp plugin dir needs rules.
"""

import json
import os

RULES = [
    {
        "id": "r18",
        "order": 10,
        "match": [
            r"r18\.dev/videos/vod/movies/detail/-/(?:id|combined)="
            r"(?P<id>[A-Za-z0-9_-]+)"
        ],
        "shots": {"hosts": ["pics.dmm.co.jp"], "cache": "auto"},
        "trailer": {
            "hosts": ["dmm.co.jp"],
            "headers": {"Referer": "https://www.dmm.co.jp/"},
        },
    },
    {
        "id": "kink",
        "order": 30,
        "match": [r"kink\.com/shoot/(?P<id>\d+)"],
        "shots": {"hosts": ["cdnp.kink.com"], "cache": "auto"},
        "trailer": {
            "hosts": ["kink.com"],
            "headers": {"Referer": "https://www.kink.com/"},
            # A legacy shoot's only preview is close to 100 MB.
            "max_mb": 128,
        },
    },
    {
        "id": "data18",
        "order": 20,
        "match": [r"data18\.com/scenes/(?P<site>\d)(?P<scene>\d{2,})"],
        "shots": {
            "hosts": ["dt18.com"],
            "headers": {"Referer": "https://www.data18.com/"},
            "cache": "always",
        },
        "trailer": {
            "hosts": ["dt18.com"],
            "headers": {"Referer": "https://www.data18.com/"},
        },
    },
]


def install_rules(plugin_dir):
    root = os.path.join(plugin_dir, "assets", "scrapers")
    os.makedirs(root, exist_ok=True)
    for rule in RULES:
        with open(os.path.join(root, rule["id"] + ".json"), "w") as handle:
            json.dump(rule, handle)
