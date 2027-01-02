import unittest
from unittest.mock import patch

import httpx2

from lusor import Lusor
from lusor._client import _refuse


class ReadRetryTest(unittest.TestCase):
    def test_retry_after(self) -> None:
        cases = (
            ("Tue, 14 Nov 2023 22:13:32 GMT", 12.0),
            ("Tue Nov 14 22:13:32 2023", 12.0),
            ("Tuesday, 14-Nov-23 22:13:32 GMT", 12.0),
            ("Tue, 14 Nov 2023 22:14:50 GMT", 60.0),
            ("Tue, 14 Nov 2023 22:13:19 GMT", 1.0),
            ("8", 8.0),
            ("0", 1.0),
            ("-2", 1.0),
            ("", 1.0),
            ("120", 60.0),
            ("nan", 1.0),
            ("inf", 1.0),
            ("-inf", 1.0),
            ("not a date", 1.0),
        )
        for header, expected in cases:
            with self.subTest(header=header):
                requests: list[str] = []

                def handle(request: httpx2.Request) -> httpx2.Response:
                    requests.append(request.method)
                    if len(requests) == 1:
                        return httpx2.Response(
                            503,
                            headers={"Retry-After": header},
                            json={"error": "busy", "message": "Try again later"},
                        )
                    return httpx2.Response(200, json={"data": []})

                lusor = Lusor("synthetic-test-key")
                with httpx2.Client(
                    base_url="https://example.test",
                    transport=httpx2.MockTransport(handle),
                    event_hooks={"response": [_refuse]},
                ) as client:
                    lusor._rest.set_httpx_client(client)
                    with (
                        patch("lusor._client.time.time", return_value=1_700_000_000),
                        patch("lusor._client.time.sleep") as sleep,
                    ):
                        self.assertEqual(lusor.devices.list(), [])
                    sleep.assert_called_once_with(expected)
                self.assertEqual(requests, ["GET", "GET"])


if __name__ == "__main__":
    unittest.main()
