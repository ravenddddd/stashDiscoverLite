"""The data18 photo-list scrape, against a fixture of its own HTML."""

import unittest
from unittest import mock

from backend.services import data18, images

PHOTOS_HTML = """<div id="mediaphotos"><img class="lazy"
  src="https://cvs.dt18.com/img/3/6/137737/th8/01.jpg" />
<img class="lazy" src="https://cvs.dt18.com/img/3/6/137737/th8/02.jpg" />
<img class="lazy" src="https://cvs.dt18.com/img/3/6/137737/th8/01.jpg" />
</div>"""


class FakeResponse:
    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return PHOTOS_HTML.encode("utf-8")


class Data18Test(unittest.TestCase):
    def test_reads_the_scene_id_from_a_page_url(self):
        self.assertEqual(
            data18.data18_scene(
                [{"url": "https://www.data18.com/scenes/3137737"}]
            ),
            "3137737",
        )
        self.assertEqual(
            data18.data18_scene(
                [
                    {
                        "url": "https://www.data18.com/scenes/"
                        "1399015-our-new-thanksgiving-tradition"
                    }
                ]
            ),
            "1399015",
        )
        self.assertIsNone(
            data18.data18_scene([{"url": "https://example.com/scenes/1"}])
        )

    def test_builds_the_site_and_scene_id(self):
        self.assertEqual(
            data18.gallery_url("3137737"),
            "https://www.data18.com/sys/load_scenes_photos.php"
            "?s=3&id=137737&perms=0",
        )
        self.assertEqual(
            data18.gallery_url("1399015"),
            "https://www.data18.com/sys/load_scenes_photos.php"
            "?s=1&id=399015&perms=0",
        )

    def test_parses_thumbnails_and_upgrades_them(self):
        with mock.patch.object(
            data18.urllib.request, "urlopen", return_value=FakeResponse()
        ) as opened:
            urls = data18.gallery("3137737")

        self.assertEqual(
            urls,
            [
                "https://cvs.dt18.com/img/3/6/137737/01.jpg",
                "https://cvs.dt18.com/img/3/6/137737/02.jpg",
            ],
        )
        request = opened.call_args[0][0]
        self.assertEqual(
            request.get_header("Referer"),
            "https://www.data18.com/scenes/3137737",
        )

    def test_only_the_data18_host_is_hotlink_protected(self):
        self.assertTrue(data18.is_cdn("https://cvs.dt18.com/img/x.jpg"))
        self.assertTrue(data18.is_cdn("https://cdn.dt18.com/x.jpg"))
        self.assertFalse(data18.is_cdn("https://r18.dev/x.jpg"))


class ImageHeadersTest(unittest.TestCase):
    def test_sends_the_data18_referer_only_to_that_host(self):
        headers = images._image_headers("https://cvs.dt18.com/img/x.jpg")
        self.assertEqual(headers.get("Referer"), "https://www.data18.com/")
        self.assertNotIn(
            "Referer", images._image_headers("https://r18.dev/x.jpg")
        )
