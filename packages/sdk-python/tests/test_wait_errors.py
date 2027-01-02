import unittest
from collections.abc import Callable
from unittest.mock import patch

import httpx2

from lusor import Lusor, LusorApiError, LusorError, LusorTimeoutError

_Reply = Callable[[httpx2.Request], httpx2.Response]


def _drop(request: httpx2.Request) -> httpx2.Response:
    raise httpx2.RemoteProtocolError("Server disconnected", request=request)


def _stall(request: httpx2.Request) -> httpx2.Response:
    raise httpx2.ReadTimeout("timed out", request=request)


def _answer(status: int, body: object) -> _Reply:
    return lambda request: httpx2.Response(status, json=body)


class WaitErrorsTest(unittest.TestCase):
    """A wait that stops on a failed status read names the task, which still runs on the phone."""

    def make_sdk(self, read: _Reply) -> Lusor:
        self.requests: list[str] = []

        def respond(request: httpx2.Request) -> httpx2.Response:
            self.requests.append(request.method)
            if request.method == "POST":
                return httpx2.Response(
                    202,
                    json={"success": True, "id": "task-1", "url": "app://settings"},
                )
            return read(request)

        sdk = Lusor("fixture", base_url="https://example.invalid")
        sdk._rest._httpx_args.update(
            transport=httpx2.MockTransport(respond), trust_env=False
        )
        self.addCleanup(sdk._rest.get_httpx_client().close)
        return sdk

    def failure(
        self, read: _Reply, call: Callable[[Lusor], object] | None = None
    ) -> LusorError:
        sdk = self.make_sdk(read)
        with patch("lusor._client.time.sleep"), self.assertRaises(LusorError) as caught:
            call(sdk) if call else sdk.agent("fixture")
        return caught.exception

    def test_every_wait_names_its_task_and_how_to_read_it(self) -> None:
        calls: tuple[tuple[str, Callable[[Lusor], object]], ...] = (
            ("get_agent_status", lambda sdk: sdk.agent("fixture")),
            ("get_scrape_status", lambda sdk: sdk.scrape("app://settings")),
            ("get_crawl_status", lambda sdk: sdk.crawl("app://settings")),
            (
                "get_interact_status",
                lambda sdk: sdk.interact("app://settings", prompt="fixture"),
            ),
            ("get_scrape_status", lambda sdk: sdk.interact("app://settings")),
        )
        for read_with, call in calls:
            with self.subTest(read_with=read_with):
                error = self.failure(_drop, call)
                self.assertIn("Server disconnected", str(error))
                self.assertIn(f"{read_with}('task-1')", str(error))
                self.assertEqual(self.requests, ["POST", "GET"])

    def test_request_timeout_stays_a_timeout_error(self) -> None:
        error = self.failure(_stall)
        self.assertIsInstance(error, LusorTimeoutError)
        self.assertIn("get_agent_status('task-1')", str(error))

    def test_api_error_keeps_its_fields(self) -> None:
        body = {"error": "unavailable", "message": "Try later"}
        error = self.failure(_answer(503, body))
        assert isinstance(error, LusorApiError)
        self.assertEqual(
            (error.status_code, error.error, error.message, error.body),
            (503, "unavailable", "Try later", body),
        )
        self.assertTrue(str(error).startswith("503 unavailable: Try later"))
        self.assertIn("get_agent_status('task-1')", str(error))
        self.assertEqual(self.requests, ["POST", "GET", "GET", "GET"])

    def test_wait_timeout_names_its_task_once(self) -> None:
        processing = {
            "success": True,
            "status": "processing",
            "expiresAt": None,
            "recordingUrl": "",
            "error": None,
        }
        for read in (_answer(200, processing), _stall):
            with self.subTest(read=read):
                error = self.failure(read, lambda sdk: sdk.agent("fixture", timeout=1))
                self.assertIsInstance(error, LusorTimeoutError)
                self.assertTrue(str(error).startswith("Stopped waiting for task"))
                self.assertEqual(str(error).count("get_agent_status"), 1)

    def test_direct_status_read_is_unchanged(self) -> None:
        sdk = self.make_sdk(_drop)
        with self.assertRaises(LusorError) as caught:
            sdk.get_agent_status("task-1")
        self.assertEqual(
            str(caught.exception), "The request failed: Server disconnected"
        )


if __name__ == "__main__":
    unittest.main()
