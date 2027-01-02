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


def _read(
    *chunks: bytes, content_type: str = "text/event-stream"
) -> list[ServerSentEvent]:
    response = httpx2.Response(
        200,
        headers={"content-type": content_type},
        stream=_Chunks(list(chunks)),
    )
    return list(EventStream(response))


class EventStreamTest(unittest.TestCase):
    def test_sse_uses_utf8_even_with_a_different_charset(self) -> None:
        payload = {"text": "café, 日本語, مرحبا, 🚀"}
        encoded_payload = json.dumps(payload, ensure_ascii=False)
        body = f"event: progress\nid: 7\ndata: {encoded_payload}\n\n".encode("utf-8")
        expected = [ServerSentEvent("progress", payload, "7")]
        for content_type in (
            "text/event-stream",
            "text/event-stream; charset=utf-8",
            "text/event-stream; charset=iso-8859-1",
            "text/event-stream; charset=utf-16",
        ):
            with self.subTest(content_type=content_type, chunks="one"):
                self.assertEqual(_read(body, content_type=content_type), expected)
            with self.subTest(content_type=content_type, chunks="one byte each"):
                self.assertEqual(
                    _read(
                        *(body[i : i + 1] for i in range(len(body))),
                        content_type=content_type,
                    ),
                    expected,
                )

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
