import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import LusorClient from "../src/index.js";

interface Seen {
    method?: string;
    body: string;
    headers: Record<string, string | string[] | undefined>;
}

let server: Server;
let baseUrl: string;
let seen: Seen[] = [];

beforeAll(async () => {
    server = createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => {
            body += chunk;
        });
        req.on("end", () => {
            seen.push({ method: req.method, body, headers: req.headers });
            if (req.url === "/redirect") {
                res.writeHead(307, { location: "/v1/tasks" });
            }
            res.end("{}");
        });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
    server.close();
});

const post = (path = "/v1/tasks") =>
    new Request(`${baseUrl}${path}`, {
        method: "POST",
        body: '{"task":"hi"}',
        headers: { "content-type": "application/json", "x-trace": "1" },
    });

async function send(input: Request, init?: RequestInit): Promise<Seen> {
    seen = [];
    await new LusorClient({ apiKey: "test", baseUrl }).fetch(input, init);
    return seen.at(-1)!;
}

describe("lusor.fetch() with a Request", () => {
    test.each([
        ["no init", undefined],
        ["an empty init", {}],
        ["a signal", { signal: new AbortController().signal }],
        ["undefined properties", { method: undefined, headers: undefined, body: undefined }],
    ] as [string, RequestInit | undefined][])("keeps the method, body and headers with %s", async (_label, init) => {
        const got = await send(post(), init);

        expect(got.method).toBe("POST");
        expect(got.body).toBe('{"task":"hi"}');
        expect(got.headers["content-type"]).toBe("application/json");
        expect(got.headers["x-trace"]).toBe("1");
        expect(got.headers["x-api-key"] ?? got.headers.authorization).toBeDefined();
    });

    test("lets init override the method and body", async () => {
        const got = await send(post(), { method: "PUT", body: "new" });

        expect(got.method).toBe("PUT");
        expect(got.body).toBe("new");
        expect(got.headers["x-trace"]).toBe("1");
    });

    test("replaces the Request's headers with init.headers, as fetch() does", async () => {
        const got = await send(post(), { headers: { "x-other": "2" } });

        expect(got.method).toBe("POST");
        expect(got.body).toBe('{"task":"hi"}');
        expect(got.headers["x-other"]).toBe("2");
        expect(got.headers["x-trace"]).toBeUndefined();
    });

    test("sends the body again on a same-origin 307 redirect", async () => {
        const got = await send(post("/redirect"));

        expect(seen).toHaveLength(2);
        expect(got.method).toBe("POST");
        expect(got.body).toBe('{"task":"hi"}');
    });

    test("sends a GET Request without a body", async () => {
        const got = await send(new Request(`${baseUrl}/v1/me`), {});

        expect(got.method).toBe("GET");
        expect(got.body).toBe("");
    });
});
