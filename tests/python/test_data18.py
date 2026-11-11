"""The data18 page scrape, against fixtures of its own HTML."""

import unittest
from unittest import mock

from backend.services import data18, images

PHOTOS_HTML = """<div id="mediaphotos"><img class="lazy"
  src="https://cvs.dt18.com/img/3/6/137737/th8/01.jpg" />
<img class="lazy" src="https://cvs.dt18.com/img/3/6/137737/th8/02.jpg" />
<img class="lazy" src="https://cvs.dt18.com/img/3/6/137737/th8/01.jpg" />
</div>"""

NEW_PHOTOS_HTML = """<img class="lazy"
  data-src="https://imb.dt18.com/338/3018/398922/th8_2/01.jpg" />"""

SCENE_HTML = """<a href="https://www.data18.com/g/scenes/3137737/2546?c=1">
gallery</a>"""


class FakeResponse:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return self.body.encode("utf-8")


class FakeOpener:
    """Hands out the fixture bodies in order and records the requests."""

    def __init__(self, bodies):
        self.bodies = list(bodies)
        self.requests = []

    def open(self, request, timeout=None):
        self.requests.append(request)
        return FakeResponse(self.bodies.pop(0))


class Data18Test(unittest.TestCase):
    def setUp(self):
        data18._OPENER = None

    def tearDown(self):
        data18._OPENER = None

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
        page = "https://www.data18.com/scenes/1399097-messy-massage-amazing-anal"
        self.assertEqual(data18.data18_page([{"url": page}]), page)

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
        opener = FakeOpener([PHOTOS_HTML])
        data18._OPENER = opener
        urls = data18.gallery("3137737")

        self.assertEqual(
            urls,
            [
                "https://cvs.dt18.com/img/3/6/137737/01.jpg",
                "https://cvs.dt18.com/img/3/6/137737/02.jpg",
            ],
        )
        request = opener.requests[0]
        self.assertEqual(
            request.get_header("Referer"),
            "https://www.data18.com/scenes/3137737",
        )

    def test_reads_the_new_photo_layout(self):
        data18._OPENER = FakeOpener([NEW_PHOTOS_HTML])
        self.assertEqual(
            data18.gallery("1398922"),
            ["https://imb.dt18.com/338/3018/398922/t01.jpg"],
        )

    def test_uses_the_load_pages_video_url(self):
        scene = (
            '<script>$("#sinit").load("/sys/load/scenes/1399097/0/0/2");'
            "</script>"
        )
        load = (
            "<script>var videoURL = "
            "'https://cvs.dt18.com/scenes/1/1/2945/2-399097.mp4';</script>"
        )
        data18._OPENER = FakeOpener([scene])
        with mock.patch.object(
            data18.urllib.request,
            "urlopen",
            return_value=FakeResponse(load),
        ):
            self.assertEqual(
                data18.trailer("1399097"),
                "https://cvs.dt18.com/scenes/1/1/2945/2-399097.mp4",
            )

    def test_reads_the_preview_trailer(self):
        opener = FakeOpener([SCENE_HTML])
        data18._OPENER = opener
        with mock.patch.object(data18, "_exists", return_value=True):
            self.assertEqual(
                data18.trailer(
                    "3137737",
                    ["https://cvs.dt18.com/img/3/6/137737/01.jpg"],
                ),
                "https://cvs.dt18.com/scenes/3/6/2546/137737.mp4",
            )
        self.assertEqual(
            opener.requests[0].full_url,
            "https://www.data18.com/scenes/3137737",
        )

    def test_a_page_without_the_gallery_link_has_no_trailer(self):
        data18._OPENER = FakeOpener(["<html></html>"])
        self.assertEqual(
            data18.trailer(
                "3137737",
                ["https://cvs.dt18.com/img/3/6/137737/01.jpg"],
            ),
            "",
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
