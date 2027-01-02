import unittest
from uuid import UUID

import httpx2

from lusor import Lusor, LusorApiError, LusorError, ServerSentEvent


class InstallStreamTest(unittest.TestCase):
    def open_events(
        self,
        media_type: str | None,
        status: int = 200,
        *,
        body: bytes = b'data: {"ready":true}\n\n',
    ):
        sdk = Lusor(api_key="fixture", base_url="https://example.invalid")
        headers = {} if media_type is None else {"Content-Type": media_type}
        self.response = httpx2.Response(
            status, headers=headers, stream=httpx2.ByteStream(body)
        )
        sdk._rest._httpx_args.update(
            transport=httpx2.MockTransport(lambda _: self.response), trust_env=False
        )
        self.addCleanup(sdk._rest.get_httpx_client().close)
        return sdk.device("fixture", workspace_id=UUID(int=1)).app_installs.events()

    def test_wrong_media_type_closes_before_reading(self):
        for value in (None, "text/html", "application/json", "text/event-stream-extra"):
            with self.subTest(value=value):
                with self.assertRaisesRegex(LusorError, "text/event-stream"):
                    self.open_events(value)
                self.assertTrue(self.response.is_closed)
                self.assertFalse(self.response.is_stream_consumed)

    def test_accepts_parameters_and_case(self):
        with self.open_events("Text/Event-Stream; charset=utf-8") as events:
            self.assertEqual(list(events), [ServerSentEvent("message", {"ready": True})])

    def test_install_events_ignore_conflicting_charset(self):
        body = 'data: {"name":"café 日本語"}\n\n'.encode("utf-8")
        with self.open_events(
            "text/event-stream; charset=iso-8859-1", body=body
        ) as events:
            self.assertEqual(
                list(events), [ServerSentEvent("message", {"name": "café 日本語"})]
            )

    def test_http_failure_keeps_api_error(self):
        with self.assertRaises(LusorApiError):
            self.open_events("text/html", 503)
