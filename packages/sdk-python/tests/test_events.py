import json
import unittest
from collections.abc import Iterator

import httpx2

from lusor._events import EventStream, ServerSentEvent


class _Chunks(httpx2.SyncByteStream):
    def __init__(self, chunks: list[bytes]) -> None:
        self._chunks = chunks

    def __iter__(self) -> Iterator[bytes]:
        yield from self._chunks


def _read(*chunks: bytes) -> list[ServerSentEvent]:
    response = httpx2.Response(
        200,
        headers={"content-type": "text/event-stream"},
        stream=_Chunks(list(chunks)),
    )
    return list(EventStream(response))


class EventStreamTest(unittest.TestCase):
    def test_ignores_one_leading_utf8_bom(self) -> None:
        body = "\ufeffdata: 1\n\ndata: 2\n\n".encode()
        expected = [ServerSentEvent("message", 1), ServerSentEvent("message", 2)]
        self.assertEqual(_read(body), expected)
        self.assertEqual(_read(*(body[i:i+1] for i in range(len(body)))), expected)

    def test_does_not_remove_other_boms(self) -> None:
        body = "\ufeff\ufeffdata: ignored\n\ndata: \ufeffkept\n\n\ufeffdata: ignored\n\n".encode()
        self.assertEqual(_read(body), [ServerSentEvent("message", "\ufeffkept")])

    def test_keeps_unicode_line_separators_inside_data(self) -> None:
        payload = {"text": "a\u2028b\u2029c\x85d"}
        body = f"data: {json.dumps(payload, ensure_ascii=False)}\n\n".encode()
        self.assertEqual(_read(body), [ServerSentEvent("message", payload)])

    def test_ends_lines_at_lf_crlf_and_cr(self) -> None:
        for end in ("\n", "\r\n", "\r"):
            body = f"event: step{end}id: 7{end}data: 1{end}data: 2{end}{end}".encode()
            expected = [ServerSentEvent("step", "1\n2", "7")]
            with self.subTest(end=end):
                self.assertEqual(_read(body), expected)
            with self.subTest(end=end, chunks="one byte each"):
                self.assertEqual(
                    _read(*(body[i : i + 1] for i in range(len(body)))), expected
                )


if __name__ == "__main__":
    unittest.main()
