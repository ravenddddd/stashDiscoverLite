"""The settings page's read of the scraper chain."""

import json
import tempfile
import unittest

from backend.ops import scrapers as op
from backend.store import db, schema


class ScraperChainTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        from .scraper_rules import install_rules

        install_rules(self.dir)
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, shots_json,"
                " trailer_url) VALUES(?, ?, ?, ?)",
                (
                    "e",
                    "s1",
                    json.dumps(
                        [
                            "https://pics.dmm.co.jp/a.jpg",
                            "https://cvs.dt18.com/img/1.jpg",
                        ]
                    ),
                    "https://cc3001.dmm.co.jp/p.mp4",
                ),
            )

    def test_the_chain_is_ordered_with_one_sample_per_media(self):
        rules = op.list_rules(self.conn, {}, self.dir)["rules"]
        self.assertEqual([rule["id"] for rule in rules], ["r18", "data18"])
        self.assertEqual(
            rules[0]["shots"],
            {
                "cache": "auto",
                "hosts": ["pics.dmm.co.jp"],
                "sample": "https://pics.dmm.co.jp/a.jpg",
            },
        )
        # The trailer sample is the preview, never a still on a matching host:
        # the settings page probes it as a video.
        self.assertEqual(
            rules[0]["trailer"]["sample"],
            "https://cc3001.dmm.co.jp/p.mp4",
        )
        self.assertEqual(
            rules[1]["shots"],
            {"cache": "always", "hosts": ["dt18.com"], "sample": ""},
        )

    def test_a_rule_without_a_stored_sample_still_lists_its_hosts(self):
        with self.conn:
            self.conn.execute("DELETE FROM scenes")
        rules = op.list_rules(self.conn, {}, self.dir)["rules"]
        self.assertEqual(rules[0]["shots"]["sample"], "")
        self.assertEqual(rules[0]["shots"]["hosts"], ["pics.dmm.co.jp"])
