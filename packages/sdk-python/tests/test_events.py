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
    def test_close_discards_buffered_events(self) -> None:
        response = httpx2.Response(200, stream=_Chunks([b"data: 1\n\ndata: 2\n\n"]))
        stream = EventStream(response)
        events = iter(stream)
        self.assertEqual(next(events), ServerSentEvent("message", 1))

        stream.close()

        self.assertTrue(response.is_closed)
        self.assertEqual(list(events), [])

    def test_context_exit_stops_iterator_before_another_read(self) -> None:
        class SingleRead(httpx2.SyncByteStream):
            def __iter__(self) -> Iterator[bytes]:
                yield b"data: 1\n\n"
                raise AssertionError("read from the transport after closing")

        with EventStream(httpx2.Response(200, stream=SingleRead())) as stream:
            events = iter(stream)
            self.assertEqual(next(events), ServerSentEvent("message", 1))

        self.assertEqual(list(events), [])

    def test_open_iterator_keeps_buffered_and_later_events(self) -> None:
        self.assertEqual(
            _read(b"data: 1\n\ndata: 2\n\n", b"data: 3\n\n"),
            [ServerSentEvent("message", n) for n in (1, 2, 3)],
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
