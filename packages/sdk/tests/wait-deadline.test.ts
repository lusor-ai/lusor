import { afterAll, afterEach, describe, expect, jest, test } from "bun:test";
import { readBefore } from "../src/agent.js";
import LusorClient, { LusorError, LusorTimeoutError } from "../src/index.js";

type Reply = { status: string; [field: string]: unknown };
type Read = (signal: AbortSignal, read: number) => Promise<Response>;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

/** A client whose task starts at once and whose status reads are answered by `read`. */
function client(read: Read) {
    const reads: AbortSignal[] = [];
    const fetchFn = async (_url: unknown, init?: RequestInit) => {
        if (init?.method === "POST") return json({ success: true, id: "task-1", status: "processing" });
        const signal = init!.signal!;
        reads.push(signal);
        return read(signal, reads.length);
    };
    const lusor = new LusorClient({ apiKey: "test", baseUrl: "http://lusor.test", fetch: fetchFn as typeof fetch });
    return { lusor, reads };
}

/** Never answers; rejects, as fetch does, once its signal aborts. */
const stalled: Read = (signal) =>
    new Promise((_, reject) => {
        if (signal.aborted) return reject(signal.reason);
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
const answers =
    (...replies: Reply[]): Read =>
    async (_signal, read) =>
        json({ success: true, id: "task-1", ...replies[Math.min(read, replies.length) - 1] });

async function failure(call: Promise<unknown>): Promise<{ error: Error; ms: number }> {
    const started = performance.now();
    const error = await call.then(
        (value) => {
            throw new Error(`expected a rejection, got ${JSON.stringify(value)}`);
        },
        (reason: Error) => reason,
    );
    return { error, ms: performance.now() - started };
}

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => void unhandled.push(reason);
process.on("unhandledRejection", onUnhandled);
afterAll(() => void process.off("unhandledRejection", onUnhandled));
afterEach(async () => {
    await Bun.sleep(20);
    expect(unhandled.splice(0)).toEqual([]);
});

const metadata = { scrapeId: "task-1" };
const waits = [
    {
        name: "agent",
        readWith: 'getAgentStatus("task-1")',
        stillRunning: "after 0.5s (last status: processing)",
        run: (lusor: LusorClient, options: object) => lusor.agent({ prompt: "check version" }, options),
        completed: { status: "completed", data: "ios 18" },
        expected: { status: "completed", data: "ios 18" },
    },
    {
        name: "scrape",
        readWith: 'getScrapeStatus("task-1")',
        stillRunning: "is still processing after 0.5s",
        run: (lusor: LusorClient, options: object) => lusor.scrape("app://settings", {}, options),
        completed: { status: "completed", markdown: "# Settings", metadata },
        expected: { markdown: "# Settings", metadata },
    },
    {
        name: "crawl",
        readWith: 'getCrawlStatus("task-1")',
        stillRunning: "is still processing after 0.5s",
        run: (lusor: LusorClient, options: object) => lusor.crawl("app://settings", {}, options),
        completed: { status: "completed", data: [] },
        expected: { status: "completed", data: [] },
    },
];

describe.each(waits)("$name() waiting", ({ run, readWith, stillRunning, completed, expected }) => {
    test("a stalled status read ends at timeoutSeconds and is cancelled, not abandoned", async () => {
        const { lusor, reads } = client(stalled);
        const { error, ms } = await failure(run(lusor, { timeoutSeconds: 0.3, timeoutInSeconds: 1.5, maxRetries: 0 }));
        expect(error).toBeInstanceOf(LusorTimeoutError);
        expect(error.message).toContain(readWith);
        expect(ms).toBeLessThan(1_000);
        expect(reads.map((signal) => signal.aborted)).toEqual([true]);
    });

    test("retries of a status read do not outlive timeoutSeconds", async () => {
        const { lusor } = client(async () => json({ error: "busy" }, 429, { "Retry-After": "2" }));
        const { error, ms } = await failure(run(lusor, { timeoutSeconds: 0.3, maxRetries: 1 }));
        expect(error).toBeInstanceOf(LusorTimeoutError);
        expect(ms).toBeLessThan(1_000);
    });

    test("a wait that runs out between reads sleeps the leftover time, reads once more, then names the last status", async () => {
        const { lusor, reads } = client(answers({ status: "processing" }));
        const { error, ms } = await failure(run(lusor, { timeoutSeconds: 0.5, pollIntervalSeconds: 2 }));
        expect(error).toBeInstanceOf(LusorTimeoutError);
        expect(error.message).toContain(stillRunning);
        expect(error.message).toContain(readWith);
        expect(reads.length).toBe(2);
        expect(ms).toBeGreaterThanOrEqual(450);
        expect(ms).toBeLessThan(2_000);
    });

    test("when less than one poll interval remains, the wait sleeps that leftover time and returns a completion on the final status read", async () => {
        let completedAt = 0;
        const { lusor, reads } = client(async (signal, read) => {
            if (read === 1) {
                completedAt = performance.now() + 120;
                return answers({ status: "processing" })(signal, read);
            }
            const waitMs = Math.max(completedAt - performance.now(), 0);
            if (waitMs > 0) await Bun.sleep(waitMs);
            return answers(completed)(signal, read);
        });
        const started = performance.now();
        expect(await run(lusor, { timeoutSeconds: 0.4, pollIntervalSeconds: 2 })).toMatchObject(expected);
        expect(reads.length).toBe(2);
        expect(performance.now() - started).toBeGreaterThanOrEqual(350);
        expect(performance.now() - started).toBeLessThan(2_000);
        expect(reads.some((signal) => signal.aborted)).toBe(false);
    });

    test("an answer that arrives before the deadline is returned", async () => {
        const { lusor, reads } = client(answers({ status: "processing" }, completed));
        expect(await run(lusor, { timeoutSeconds: 5, pollIntervalSeconds: 1 })).toMatchObject(expected);
        expect(reads.length).toBe(2);
        expect(reads.some((signal) => signal.aborted)).toBe(false);
    });

    test("timeoutSeconds: 0 sets no deadline", async () => {
        const slow = answers(completed);
        const { lusor } = client(async (signal, read) => {
            await Bun.sleep(200);
            return slow(signal, read);
        });
        expect(await run(lusor, { timeoutSeconds: 0 })).toMatchObject(expected);
    });

    test.each([Infinity, 30 * 24 * 3600])("timeoutSeconds: %p, longer than one timer can run, does not end the wait early", async (timeoutSeconds) => {
        const { lusor } = client(async (signal, read) => {
            await Bun.sleep(50);
            return answers(completed)(signal, read);
        });
        expect(await run(lusor, { timeoutSeconds })).toMatchObject(expected);
    });

    test("the caller's abort ends a stalled read as an abort, not a timeout", async () => {
        const { lusor, reads } = client(stalled);
        const caller = new AbortController();
        setTimeout(() => caller.abort(), 100);
        const { error, ms } = await failure(run(lusor, { timeoutSeconds: 5, abortSignal: caller.signal }));
        expect(error).toBeInstanceOf(LusorError);
        expect(error).not.toBeInstanceOf(LusorTimeoutError);
        expect(error.message).toContain("aborted");
        expect(ms).toBeLessThan(1_000);
        expect(reads[0]!.aborted).toBe(true);
    });

    test("an API error from a status read passes through unchanged", async () => {
        const { lusor } = client(async () => json({ error: "not_found" }, 404));
        const { error } = await failure(run(lusor, { timeoutSeconds: 5 }));
        expect(error).toMatchObject({ statusCode: 404 });
    });
});

describe("a deadline longer than one timer can run", () => {
    const MAX_TIMER_MS = 2 ** 31 - 1;
    const flush = async () => {
        for (let i = 0; i < 10; i++) await Promise.resolve();
    };
    /** A stalled read under fake timers, with what it has settled to so far. */
    function wait(timeoutMs: number) {
        jest.useFakeTimers();
        const state: { signal?: AbortSignal; error?: unknown } = {};
        const caller = new AbortController();
        const read = (signal: AbortSignal) => stalled((state.signal = signal), 1);
        readBefore(Date.now() + timeoutMs, () => new LusorTimeoutError("expired"), read, caller.signal).catch(
            (error: unknown) => void (state.error = error),
        );
        return { state, caller };
    }
    afterEach(() => void jest.useRealTimers());

    test("expires at the deadline, not when the first timer ends", async () => {
        const { state } = wait(2 * MAX_TIMER_MS + 1_000);
        for (const ms of [MAX_TIMER_MS, MAX_TIMER_MS, 999]) {
            jest.advanceTimersByTime(ms);
            await flush();
            expect(state.error).toBeUndefined();
            expect(state.signal!.aborted).toBe(false);
        }
        jest.advanceTimersByTime(1);
        await flush();
        expect(state.error).toBeInstanceOf(LusorTimeoutError);
        expect(state.signal!.aborted).toBe(true);
        expect(jest.getTimerCount()).toBe(0);
    });

    test("Infinity never expires, and the caller's abort still ends the wait and its timer", async () => {
        const { state, caller } = wait(Infinity);
        for (let i = 0; i < 5; i++) {
            jest.advanceTimersByTime(MAX_TIMER_MS);
            await flush();
            expect(state.error).toBeUndefined();
            expect(state.signal!.aborted).toBe(false);
        }
        const reason = new Error("caller gave up");
        caller.abort(reason);
        await flush();
        expect(state.error).toBe(reason);
        expect(jest.getTimerCount()).toBe(0);
    });
});

test("a failed scrape throws its reason and a failed crawl is returned", async () => {
    const failed = { status: "failed", error: "app_not_installed: no such app" };
    const scrape = await failure(client(answers(failed)).lusor.scrape("app://x", {}, { timeoutSeconds: 5 }));
    expect(scrape.error.message).toContain(failed.error);
    expect(await client(answers(failed)).lusor.crawl("app://x", {}, { timeoutSeconds: 5 })).toMatchObject(failed);
});

test("a finished wait leaves no timer holding the process open", async () => {
    const script = `
        const { default: LusorClient } = await import(${JSON.stringify(new URL("../src/index.ts", import.meta.url).href)});
        const body = (init) => init.method === "POST" ? { success: true, id: "t", status: "processing" }
            : { success: true, id: "t", status: "completed", markdown: "", data: [], metadata: { scrapeId: "t" } };
        const lusor = new LusorClient({ apiKey: "k", baseUrl: "http://lusor.test",
            fetch: async (_url, init) => new Response(JSON.stringify(body(init)), { headers: { "content-type": "application/json" } }) });
        await lusor.scrape("app://x", {}, { timeoutSeconds: 60 });
        await lusor.crawl("app://x", {}, { timeoutSeconds: 60 });`;
    const child = Bun.spawn([process.execPath, "-e", script], { stderr: "inherit" });
    const ended = await Promise.race([child.exited, Bun.sleep(4_000).then(() => "still running")]);
    child.kill();
    expect(ended).toBe(0);
});
