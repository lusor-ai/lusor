import { describe, expect, test } from "bun:test";
import LusorClient from "../src/index.js";
import { LogLevel } from "../src/core/logging/logger.js";

function createTestClient(baseUrl: string, onRequest?: (url: string) => void, logger?: { debug: (m: string, ...a: unknown[]) => void; info: (m: string, ...a: unknown[]) => void; warn: (m: string, ...a: unknown[]) => void; error: (m: string, ...a: unknown[]) => void }) {
    return new LusorClient({
        apiKey: "test",
        baseUrl,
        ...(logger ? { logging: { level: LogLevel.Debug, logger, silent: false } } : {}),
        fetch: (async (input: RequestInfo | URL) => {
            onRequest?.(String(input));
            return new Response("{}", { status: 200 });
        }) as unknown as typeof fetch,
    });
}

describe("lusor.fetch() relative URL resolution", () => {
    test.each([
        ["query string", "https://api.lusor.test", "/v1/sessions?limit=5&offset=10", "https://api.lusor.test/v1/sessions?limit=5&offset=10"],
        ["query string without leading slash", "https://api.lusor.test", "v1/sessions?limit=5", "https://api.lusor.test/v1/sessions?limit=5"],
        ["fragment", "https://api.lusor.test", "/v1/me#profile", "https://api.lusor.test/v1/me#profile"],
        ["query string and fragment", "https://api.lusor.test", "/v1/sessions?limit=5#top", "https://api.lusor.test/v1/sessions?limit=5#top"],
        ["fragment containing question mark", "https://api.lusor.test", "/v1/me#section?notquery=1", "https://api.lusor.test/v1/me#section?notquery=1"],
        ["base URL with path prefix", "https://api.lusor.test/proxy", "/v1/sessions?limit=5#top", "https://api.lusor.test/proxy/v1/sessions?limit=5#top"],
        ["trailing slash with query string", "https://api.lusor.test", "/v1/sessions/?limit=5", "https://api.lusor.test/v1/sessions/?limit=5"],
        ["query-only relative URL", "https://api.lusor.test/v1/sessions", "?limit=5", "https://api.lusor.test/v1/sessions?limit=5"],
        ["plain relative path", "https://api.lusor.test", "/v1/me", "https://api.lusor.test/v1/me"],
        ["base URL with query and relative query", "https://api.lusor.test/proxy?region=us", "/v1/sessions?limit=5", "https://api.lusor.test/proxy/v1/sessions?region=us&limit=5"],
        ["base URL with query and relative query+fragment", "https://api.lusor.test/proxy?region=us", "/v1/sessions?limit=5#top", "https://api.lusor.test/proxy/v1/sessions?region=us&limit=5#top"],
        ["base URL with query and query-only relative URL", "https://api.lusor.test/proxy?region=us", "?limit=5", "https://api.lusor.test/proxy?region=us&limit=5"],
        ["base URL with query and plain relative path", "https://api.lusor.test/proxy?region=us", "/v1/sessions", "https://api.lusor.test/proxy/v1/sessions?region=us"],
        ["base URL with query and fragment-only relative URL", "https://api.lusor.test/proxy?region=us", "#top", "https://api.lusor.test/proxy?region=us#top"],
        ["base URL with trailing ampersand in query", "https://api.lusor.test/proxy?region=us&", "/v1/sessions?limit=5", "https://api.lusor.test/proxy/v1/sessions?region=us&limit=5"],
        ["base URL with empty query", "https://api.lusor.test/proxy?", "/v1/sessions?limit=5", "https://api.lusor.test/proxy/v1/sessions?limit=5"],
        ["base URL with fragment and relative query", "https://api.lusor.test/proxy#section", "/v1/sessions?limit=5", "https://api.lusor.test/proxy/v1/sessions?limit=5#section"],
        ["base URL with fragment and relative query+fragment", "https://api.lusor.test/proxy#section", "/v1/sessions?limit=5#top", "https://api.lusor.test/proxy/v1/sessions?limit=5#top"],
        ["base URL with query+fragment and relative query", "https://api.lusor.test/proxy?region=us#section", "/v1/sessions?limit=5", "https://api.lusor.test/proxy/v1/sessions?region=us&limit=5#section"],
        ["base URL with query+fragment and relative query+fragment", "https://api.lusor.test/proxy?region=us#section", "/v1/sessions?limit=5#top", "https://api.lusor.test/proxy/v1/sessions?region=us&limit=5#top"],
    ])("preserves %s", async (_label, baseUrl, input, expected) => {
        const seen: string[] = [];
        const client = createTestClient(baseUrl, (url) => seen.push(url));

        await client.fetch(input);

        expect(seen).toEqual([expected]);
    });

    test("keeps query delimiter unencoded so redactUrl redacts sensitive params in debug logs", async () => {
        const seen: string[] = [];
        const logged: string[] = [];
        const record = (message: string, ...args: unknown[]) => {
            logged.push(`${message} ${JSON.stringify(args)}`);
        };
        const client = createTestClient(
            "https://api.lusor.test",
            (url) => seen.push(url),
            { debug: record, info: record, warn: record, error: record },
        );

        await client.fetch("/v1/me?token=xyz123&limit=5");

        expect(seen).toEqual(["https://api.lusor.test/v1/me?token=xyz123&limit=5"]);
        expect(logged.length).toBeGreaterThanOrEqual(2);
        for (const entry of logged) {
            expect(entry).not.toContain("xyz123");
            expect(entry).toContain("token=[REDACTED]");
            expect(entry).toContain("limit=5");
        }
    });
});
