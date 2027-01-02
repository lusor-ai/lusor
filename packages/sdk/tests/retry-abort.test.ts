import { describe, expect, test } from "bun:test";
import LusorClient, { LusorError } from "../src/index.js";
import { requestWithRetries } from "../src/core/fetcher/requestWithRetries.js";

const reply = (status: number, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify({ success: status < 400, id: "t", status: "processing" }), {
        status,
        headers: { "content-type": "application/json", ...headers },
    });

/** Counts attempts, and answers even when the signal is aborted: a custom fetch may ignore it. */
function requests(...replies: Response[]) {
    const sent: number[] = [];
    const send = async () => {
        sent.push(performance.now());
        return replies[Math.min(sent.length, replies.length) - 1]!.clone();
    };
    return { sent, send };
}

/** Counts the abort listeners left on a signal. */
function counted() {
    const controller = new AbortController();
    const { signal } = controller;
    let listeners = 0;
    const add = signal.addEventListener.bind(signal);
    const remove = signal.removeEventListener.bind(signal);
    signal.addEventListener = ((...args: Parameters<typeof add>) => (listeners++, add(...args))) as typeof add;
    signal.removeEventListener = ((...args: Parameters<typeof remove>) => (listeners--, remove(...args))) as typeof remove;
    return { controller, signal, listeners: () => listeners };
}

/** Replaces the global timers, so that a test decides when the wait before a retry ends. */
async function withManualTimers(run: (pending: Map<number, () => void>) => Promise<void>) {
    const { setTimeout, clearTimeout } = globalThis;
    const pending = new Map<number, () => void>();
    let id = 0;
    globalThis.setTimeout = ((fn: () => void) => (pending.set(++id, fn), id)) as unknown as typeof setTimeout;
    globalThis.clearTimeout = ((timer: number) => void pending.delete(timer)) as unknown as typeof clearTimeout;
    try {
        await run(pending);
    } finally {
        Object.assign(globalThis, { setTimeout, clearTimeout });
    }
}

/** Lets promise callbacks run until the wait before a retry has started. */
async function retryWait(pending: Map<number, () => void>) {
    for (let i = 0; i < 100 && pending.size === 0; i++) await Promise.resolve();
    expect(pending.size).toBe(1);
    return [...pending.values()][0]!;
}

const elapsed = async (work: Promise<unknown>) => {
    const started = performance.now();
    const outcome = await work.then((value) => ({ value }), (error: unknown) => ({ error }));
    return { ...outcome, ms: performance.now() - started } as { value?: unknown; error?: unknown; ms: number };
};

describe("requestWithRetries", () => {
    for (const [name, headers] of [
        ["Retry-After", { "Retry-After": "2" }],
        ["X-RateLimit-Reset", { "X-RateLimit-Reset": String(Math.ceil(Date.now() / 1000) + 30) }],
        ["exponential backoff", {}],
    ] as const) {
        test(`an abort ends the wait for ${name} and sends nothing more`, async () => {
            const { sent, send } = requests(reply(429, headers));
            const { controller, signal, listeners } = counted();
            const reason = new Error("caller gave up");
            setTimeout(() => controller.abort(reason), 100);
            const { error, ms } = await elapsed(requestWithRetries(send, 1, signal));
            expect(error).toBe(reason);
            expect(ms).toBeLessThan(600);
            expect(sent.length).toBe(1);
            expect(listeners()).toBe(0);
        });
    }

    test("a signal that is already aborted sends nothing", async () => {
        const { sent, send } = requests(reply(200));
        const { error } = await elapsed(requestWithRetries(send, 2, AbortSignal.abort()));
        expect(error).toMatchObject({ name: "AbortError" });
        expect(sent.length).toBe(0);
    });

    test("an explicit null reason is kept, before the first attempt and during the wait", async () => {
        const { sent, send } = requests(reply(503));
        const before = await elapsed(requestWithRetries(send, 1, AbortSignal.abort(null)));
        expect(before).toHaveProperty("error", null);
        expect(sent.length).toBe(0);

        await withManualTimers(async (pending) => {
            const controller = new AbortController();
            const work = elapsed(requestWithRetries(send, 1, controller.signal));
            await retryWait(pending);
            controller.abort(null);
            expect(await work).toHaveProperty("error", null);
            expect(sent.length).toBe(1);
        });
    });

    test("an abort clears the retry timer and its listener", async () => {
        await withManualTimers(async (pending) => {
            const { sent, send } = requests(reply(503));
            const { controller, signal, listeners } = counted();
            const work = elapsed(requestWithRetries(send, 1, signal));
            await retryWait(pending);
            expect(listeners()).toBe(1);
            controller.abort();
            expect(pending.size).toBe(0);
            expect(listeners()).toBe(0);
            expect((await work).error).toBe(signal.reason);
            expect(sent.length).toBe(1);
        });
    });

    test("an abort after the retry timer fires, but before the retry is sent, stops the retry", async () => {
        await withManualTimers(async (pending) => {
            const { sent, send } = requests(reply(503), reply(200));
            const { controller, signal, listeners } = counted();
            const reason = new Error("caller gave up");
            const work = elapsed(requestWithRetries(send, 1, signal));
            const fire = await retryWait(pending);
            fire();
            expect(listeners()).toBe(0); // the wait is over, so only the check before the retry can see the abort
            controller.abort(reason);
            expect((await work).error).toBe(reason);
            expect(sent.length).toBe(1);
        });
    });

    test("an abort while an attempt is in flight is not followed by a retry", async () => {
        const controller = new AbortController();
        let sent = 0;
        const send = async () => {
            sent++;
            controller.abort();
            return reply(503);
        };
        const { error, ms } = await elapsed(requestWithRetries(send, 2, controller.signal));
        expect(error).toMatchObject({ name: "AbortError" });
        expect(ms).toBeLessThan(600);
        expect(sent).toBe(1);
    });

    test("a retry that is not aborted waits for Retry-After, succeeds, and leaves no listener", async () => {
        const { sent, send } = requests(reply(429, { "Retry-After": "1" }), reply(200));
        const { signal, listeners } = counted();
        const { value } = await elapsed(requestWithRetries(send, 2, signal));
        expect((value as Response).status).toBe(200);
        expect(sent.length).toBe(2);
        expect(sent[1]! - sent[0]!).toBeGreaterThanOrEqual(990);
        expect(listeners()).toBe(0);
    });

    test("retries run out with the last response, with or without a signal", async () => {
        for (const signal of [undefined, new AbortController().signal]) {
            const { sent, send } = requests(reply(503, { "Retry-After": "1" }));
            expect((await requestWithRetries(send, 1, signal)).status).toBe(503);
            expect(sent.length).toBe(2);
        }
    });
});

describe("LusorClient", () => {
    const client = (send: () => Promise<Response>) =>
        new LusorClient({ apiKey: "test", baseUrl: "http://lusor.test", fetch: send as unknown as typeof fetch });

    test("aborting a generated read during backoff reports the abort at once", async () => {
        const { sent, send } = requests(reply(429, { "Retry-After": "2" }));
        const caller = new AbortController();
        setTimeout(() => caller.abort(), 100);
        const { error, ms } = await elapsed(client(send).getScrapeStatus("t", { abortSignal: caller.signal, maxRetries: 1 }));
        expect(error).toBeInstanceOf(LusorError);
        expect((error as Error).message).toContain("The user aborted a request");
        expect(ms).toBeLessThan(600);
        expect(sent.length).toBe(1);
    });

    test("aborting lusor.fetch() during backoff rejects with the abort reason, as fetch does", async () => {
        const { sent, send } = requests(reply(429, { "Retry-After": "2" }));
        const caller = new AbortController();
        const reason = new Error("caller gave up");
        setTimeout(() => caller.abort(reason), 100);
        const { error, ms } = await elapsed(client(send).fetch("/v1/me", { signal: caller.signal }, { maxRetries: 1 }));
        expect(error).toBe(reason);
        expect(ms).toBeLessThan(600);
        expect(sent.length).toBe(1);
    });

    test("a null abort reason stays null from lusor.fetch() and is still a LusorError from a generated read", async () => {
        const { sent, send } = requests(reply(200));
        const signal = AbortSignal.abort(null);
        expect(await elapsed(client(send).fetch("/v1/me", { signal }))).toHaveProperty("error", null);
        const { error } = await elapsed(client(send).getScrapeStatus("t", { abortSignal: signal }));
        expect(error).toBeInstanceOf(LusorError);
        expect((error as Error).message).toBe("The user aborted a request");
        expect(sent.length).toBe(0);
    });

    test("timeoutInSeconds still bounds each attempt, not the retry waits", async () => {
        const { sent, send } = requests(reply(429, { "Retry-After": "1" }), reply(200));
        expect(await client(send).getScrapeStatus("t", { timeoutInSeconds: 0.5 })).toMatchObject({ status: "processing" });
        expect(sent.length).toBe(2);
    });
});
