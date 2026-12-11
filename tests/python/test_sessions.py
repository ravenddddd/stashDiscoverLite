"""Rule sessions: declared cookies and one-shot overrides."""

import unittest
from unittest import mock

from backend.services import scrapers

RULE = {
    "id": "data18",
    "session": {
        "headers": {"User-Agent": "test-agent"},
        "cookies": [
            {
                "url": "https://www.data18.com",
                "domain": ".data18.com",
                "path": "/",
                "name": "data_user_captcha",
                "value": "1",
            }
        ],
    },
}


class CookieMatchTest(unittest.TestCase):
    def test_a_dot_domain_covers_its_subdomains(self):
        spec = {"url": "https://www.data18.com", "domain": ".data18.com"}
        self.assertTrue(
            scrapers._cookie_applies(spec, "https://www.data18.com/scenes/1")
        )
        self.assertFalse(
            scrapers._cookie_applies(spec, "https://example.com/scenes/1")
        )

    def test_a_host_only_cookie_stays_on_that_host(self):
        spec = {"url": "https://data18.com"}
        self.assertTrue(scrapers._cookie_applies(spec, "https://data18.com/a"))
        self.assertFalse(
            scrapers._cookie_applies(spec, "https://www.data18.com/a")
        )

    def test_the_path_must_match(self):
        spec = {"url": "https://x.test", "path": "/scenes"}
        self.assertTrue(scrapers._cookie_applies(spec, "https://x.test/scenes/1"))
        self.assertFalse(scrapers._cookie_applies(spec, "https://x.test/movies"))


class SessionRequestTest(unittest.TestCase):
    def test_sends_the_declared_cookies_and_the_override(self):
        with mock.patch.object(
            scrapers, "_http", return_value="body"
        ) as http:
            body = scrapers._session_request(
                RULE,
                "https://www.data18.com/sys/frame",
                {"Referer": "https://www.data18.com/scenes/1"},
                True,
                {"last_media": "scene-0"},
            )
        self.assertEqual(body, "body")
        url = http.call_args[0][0]
        headers = http.call_args[1]["headers"]
        self.assertEqual(url, "https://www.data18.com/sys/frame")
        self.assertEqual(headers["User-Agent"], "test-agent")
        self.assertEqual(
            headers["Referer"], "https://www.data18.com/scenes/1"
        )
        # `_http` adds the AJAX header; the session request passes the flag on.
        self.assertTrue(http.call_args[1]["ajax"])
        self.assertIn("data_user_captcha=1", headers["Cookie"])
        self.assertIn("last_media=scene-0", headers["Cookie"])

    def test_a_cookie_for_another_host_is_not_sent(self):
        with mock.patch.object(
            scrapers, "_http", return_value="body"
        ) as http:
            scrapers._session_request(
                RULE, "https://example.com/x", {}, False, {}
            )
        self.assertNotIn("Cookie", http.call_args[1]["headers"])
