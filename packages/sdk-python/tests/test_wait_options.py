import unittest
from collections.abc import Callable
from unittest.mock import patch

import httpx2

from lusor import Lusor, LusorError


class WaitOptionsTest(unittest.TestCase):
    def test_invalid_wait_options_do_not_start_tasks(self) -> None:
        requests: list[tuple[str, str]] = []

        def unexpected_request(request: httpx2.Request) -> httpx2.Response:
            requests.append((request.method, request.url.path))
            self.fail("Invalid wait options must not send an HTTP request")

        with httpx2.Client(
            base_url="https://example.invalid",
            transport=httpx2.MockTransport(unexpected_request),
        ) as transport:
            client = Lusor("test-key", base_url="https://example.invalid")
            client._rest.set_httpx_client(transport)
            calls: dict[str, Callable[..., object]] = {
                "agent": lambda **opts: client.agent("test", **opts),
                "scrape": lambda **opts: client.scrape("app://settings", **opts),
                "crawl": lambda **opts: client.crawl("app://settings", **opts),
                "interact": lambda **opts: client.interact(
                    "app://settings", prompt="test", **opts
                ),
                "interact_scrape": lambda **opts: client.interact(
                    "app://settings", **opts
                ),
            }
            invalid = {
                "timeout": (-1, float("nan"), float("inf"), -float("inf")),
                "poll_interval": (float("nan"), float("inf"), -float("inf")),
            }
            for name, call in calls.items():
                for option, values in invalid.items():
                    for value in values:
                        with self.subTest(method=name, option=option, value=value):
                            requests.clear()
                            with self.assertRaisesRegex(LusorError, option):
                                call(**{option: value})
                            self.assertEqual(requests, [])

    def test_valid_wait_options_keep_existing_polling(self) -> None:
        for timeout, poll_interval, expected_sleep in ((0, 0, 1), (0, -1, 1), (900, 2, 2)):
            with self.subTest(timeout=timeout, poll_interval=poll_interval):
                requests: list[str] = []
                polls = 0

                def respond(request: httpx2.Request) -> httpx2.Response:
                    nonlocal polls
                    requests.append(request.method)
                    if request.method == "POST":
                        return httpx2.Response(202, json={"id": "test-task"})
                    polls += 1
                    return httpx2.Response(
                        200,
                        json={
                            "success": True,
                            "status": "processing" if polls == 1 else "completed",
                            "expiresAt": None,
                            "recordingUrl": "",
                            "error": None,
                            "data": "done",
                        },
                    )

                with httpx2.Client(
                    base_url="https://example.invalid",
                    transport=httpx2.MockTransport(respond),
                ) as transport:
                    client = Lusor("test-key", base_url="https://example.invalid")
                    client._rest.set_httpx_client(transport)
                    with patch("lusor._client.time.sleep") as sleep:
                        result = client.agent(
                            "test", timeout=timeout, poll_interval=poll_interval
                        )
                    self.assertEqual(result.status, "completed")
                    self.assertEqual(result.data, "done")
                    self.assertEqual(requests, ["POST", "GET", "GET"])
                    sleep.assert_called_once_with(expected_sleep)


if __name__ == "__main__":
    unittest.main()
