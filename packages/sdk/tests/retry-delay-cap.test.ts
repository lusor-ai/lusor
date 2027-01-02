import { afterEach, describe, expect, test } from "bun:test";
import { requestWithRetries } from "../src/core/fetcher/requestWithRetries.js";

const MAX_RETRY_DELAY_MS = 60_000;

const reply = (status: number, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify({ success: status < 400 }), {
        status,
        headers: { "content-type": "application/json", ...headers },
    });

/** Records the delay of every timer and fires it at once, so the retry runs without waiting. */
function recordDelays(): number[] {
    const delays: number[] = [];
    globalThis.setTimeout = ((fn: () => void, ms: number) => {
        delays.push(ms);
        queueMicrotask(fn);
        return 0;
    }) as unknown as typeof setTimeout;
    return delays;
}

const realSetTimeout = globalThis.setTimeout;
const realRandom = Math.random;
afterEach(() => {
    globalThis.setTimeout = realSetTimeout;
    Math.random = realRandom;
});

describe("retry delay cap", () => {
    test("a rate-limit reset far in the future never waits longer than the cap", async () => {
        Math.random = () => 0.999; // the largest jitter the retry can draw
        const delays = recordDelays();
        const resetAt = String(Math.ceil(Date.now() / 1000) + 600);
        let sent = 0;
        const send = async () => (++sent === 1 ? reply(429, { "X-RateLimit-Reset": resetAt }) : reply(200));

        const response = await requestWithRetries(send, 1);

        expect(response.status).toBe(200);
        expect(delays).toHaveLength(1);
        expect(delays[0]).toBeLessThanOrEqual(MAX_RETRY_DELAY_MS);
    });

    test("an exponential backoff that reaches the cap never waits longer than the cap", async () => {
        Math.random = () => 0.999;
        const delays = recordDelays();
        let sent = 0;
        const send = async () => (++sent <= 10 ? reply(503) : reply(200));

        await requestWithRetries(send, 10);

        expect(delays.length).toBeGreaterThan(0);
        for (const ms of delays) expect(ms).toBeLessThanOrEqual(MAX_RETRY_DELAY_MS);
    });
});
