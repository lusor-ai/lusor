import { expect, test } from "bun:test";
import { Stream } from "../src/core/stream/Stream.js";

function events(...chunks: string[]) {
    const encoder = new TextEncoder();
    return new Stream({
        stream: new ReadableStream({
            start(controller) {
                for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
                controller.close();
            },
        }),
        eventShape: { type: "sse" },
        parse: async (data) => data,
    });
}

test("withMetadata distinguishes install events that carry the same data", async () => {
    const stream = events(
        "event: ready\r\ndata: {}\r\n\r\neve",
        "nt: change\ndata: {}\n\n",
        'event: error\ndata: {"error":"realtime_unavailable"}\n\n',
    );
    const received = [];
    for await (const { event, data } of stream.withMetadata()) received.push({ event, data });
    expect(received).toEqual([
        { event: "ready", data: {} },
        { event: "change", data: {} },
        { event: "error", data: { error: "realtime_unavailable" } },
    ]);
});

test("a blank line resets the event name even when the block has no data", async () => {
    const stream = events(
        "event: ready\ndata: {}\n\ndata: {}\n\n",
        "event: change\n\ndata: {}\n\n",
        "event: end\ndata: {}\n",
    );
    const names = [];
    for await (const { event } of stream.withMetadata()) names.push(event);
    expect(names).toEqual(["ready", undefined, undefined, "end"]);
});

test("plain iteration leaves install event payloads unchanged", async () => {
    const stream = events("event: ready\ndata: {}\n\nevent: change\ndata: {}\n\n");
    const received = [];
    for await (const data of stream) received.push(data);
    expect(received).toEqual([{}, {}]);
});
