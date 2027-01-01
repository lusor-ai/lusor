import json
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from typing import Any, NoReturn, Self

import httpx2

from ._errors import LusorError, LusorTimeoutError

_LINE_END = re.compile(r"\r\n|\n|\r")


@dataclass(frozen=True)
class ServerSentEvent:
    """One event: its name (`message` when the server names none), its `data` decoded from JSON when it is JSON and
    its text otherwise, and the stream's last `id`."""

    event: str
    data: Any
    id: str | None = None


class EventStream:
    """An open Server-Sent Events stream. Iterating it yields each event as it arrives.

    The connection stays open until the stream ends, its `with` block exits or `close()` is called. An iterator you
    keep (`events = iter(stream)`) and stop reading holds it open, so open the stream with `with` or call `close()`.
    The stream waits up to 120 seconds for its next byte, then raises `LusorTimeoutError`. A stream is an open
    connection, so it cannot be pickled or copied.
    """

    def __init__(self, response: httpx2.Response) -> None:
        self._response: httpx2.Response | None = response

    def __iter__(self) -> Iterator[ServerSentEvent]:
        if self._response is None:
            return
        try:
            for event in _events(_lines(self._response.iter_text())):
                yield event
                # The caller may have closed the stream while we were suspended.
                # Check before asking the parser for buffered data or another read.
                if self._response is None:
                    return
        except httpx2.TimeoutException as error:
            failure: LusorError = LusorTimeoutError(
                f"The event stream timed out: {error}"
            )
        except httpx2.HTTPError as error:
            failure = LusorError(f"The event stream failed: {error}")
        else:
            return
        finally:
            self.close()
        raise failure from None

    def close(self) -> None:
        """Close the connection. A closed stream yields no more events."""
        if self._response is not None:
            self._response.close()
            self._response = None

    def __reduce__(self) -> NoReturn:
        raise TypeError(
            "An event stream cannot be pickled or copied. Read it where it was opened."
        )

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()


def _lines(chunks: Iterable[str]) -> Iterator[str]:
    """The stream's lines, ended only by LF, CRLF or CR. httpx2's `iter_lines` also ends a line at characters such as
    U+2028, which JSON may hold unescaped."""
    pending: list[str] = []
    after_cr = False
    for chunk in chunks:
        if not chunk:
            continue
        if after_cr and chunk[0] == "\n":
            chunk = chunk[1:]
        after_cr = chunk.endswith("\r")
        first, *rest = _LINE_END.split(chunk)
        pending.append(first)
        if rest:
            yield "".join(pending)
            yield from rest[:-1]
            pending = [rest[-1]]
    if last := "".join(pending):
        yield last


def _events(lines: Iterable[str]) -> Iterator[ServerSentEvent]:
    """The events in a stream's lines, read by the Server-Sent Events rules. Comments are skipped, and so is an event
    without data, which is how a server keeps a quiet connection alive."""
    name = ""
    data: list[str] = []
    last_id: str | None = None
    for line in lines:
        if not line:
            if data:
                yield ServerSentEvent(
                    name or "message", _decode("\n".join(data)), last_id
                )
            name, data = "", []
            continue
        if line.startswith(":"):
            continue
        field, _, value = line.partition(":")
        value = value.removeprefix(" ")
        if field == "event":
            name = value
        elif field == "data":
            data.append(value)
        elif field == "id" and "\0" not in value:
            last_id = value


def _decode(data: str) -> object:
    try:
        return json.loads(data)
    except ValueError:
        return data
