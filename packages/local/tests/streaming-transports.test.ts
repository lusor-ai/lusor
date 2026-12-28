import { describe, expect, test } from "bun:test";
import { createServer } from "node:net";
import { createTransport } from "../src/streaming-transports/index.js";

/** A free port on `host`, or null where the machine has no such address. */
function freePort(host: string): Promise<number | null> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(null));
    probe.listen(0, host, () => {
      const address = probe.address();
      probe.close(() => resolve(address && typeof address === "object" ? address.port : null));
    });
  });
}

async function firstChunk(url: string): Promise<string> {
  const controller = new AbortController();
  const response = await fetch(url, { signal: controller.signal });
  const chunk = await response.body!.getReader().read();
  controller.abort();
  return new TextDecoder().decode(chunk.value);
}

describe("createTransport", () => {
  test("creates valid built-in transports", () => {
    expect(createTransport({ type: "stdout" }).name).toBe("stdout");
    expect(createTransport({ type: "file", path: "/tmp/lusor-transport-test.ndjson" }).name).toBe("file");
    expect(createTransport({ type: "webhook", url: "https://example.com/events" }).name).toBe("webhook");
  });

  test("rejects malformed built-in configs and unknown transport types cleanly", () => {
    expect(() => createTransport({ type: "file" })).toThrow(/file.*path/i);
    expect(() => createTransport({ type: "file", path: "   " })).toThrow(/file.*path/i);
    expect(() => createTransport({ type: "file", path: "/tmp/a.ndjson", format: "csv" })).toThrow(/format/i);
    expect(() => createTransport({ type: "webhook" })).toThrow(/webhook.*url/i);
    expect(() => createTransport({ type: "webhook", url: "https://example.com", headers: { Authorization: 123 } })).toThrow(/headers/i);
    expect(() => createTransport({ type: "webhook", url: "https://example.com", filter: { events: [42] } })).toThrow(/filter\.events/i);
    expect(() => createTransport({ type: "sse" })).toThrow(/sse.*bind/i);
    expect(() => createTransport({ type: "sse", bind: "127.0.0.1:0", cors_origin: 123 })).toThrow(/cors_origin/i);
    expect(() => createTransport({ type: "custom-unknown" })).toThrow(/Unknown transport type/);
  });

  test.each([["127.0.0.1", "127.0.0.1"], ["::1", "[::1]"]])("sse listens on %s", async (host, inUrl) => {
    const port = await freePort(host);
    if (port === null) return;
    const transport = createTransport({ type: "sse", bind: `${inUrl}:${port}` });
    try {
      expect(await firstChunk(`http://${inUrl}:${port}/`)).toBe(":ok\n\n");
    } finally {
      await transport.close?.();
    }
  });
});
