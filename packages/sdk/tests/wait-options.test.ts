import { describe, expect, test } from "bun:test";
import LusorClient, { LusorError } from "../src/index.js";

/** A client whose fetch counts requests and completes every task at once. */
function client() {
    let requests = 0;
    const fetchFn = async (_url: unknown, init?: RequestInit) => {
        requests++;
        const body =
            init?.method === "POST"
                ? { success: true, id: "task-1", status: "processing" }
                : {
                      success: true,
                      id: "task-1",
                      status: "completed",
                      markdown: "# Settings",
                      data: [],
                      metadata: { scrapeId: "task-1" },
                  };
        return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    };
    const lusor = new LusorClient({ apiKey: "test", baseUrl: "http://lusor.test", fetch: fetchFn as typeof fetch });
    return { lusor, requests: () => requests };
}

const invalidOptions = [
    { name: "timeoutSeconds NaN", options: { timeoutSeconds: Number.NaN }, field: "timeoutSeconds" },
    { name: "timeoutSeconds negative", options: { timeoutSeconds: -5 }, field: "timeoutSeconds" },
    { name: "timeoutSeconds -Infinity", options: { timeoutSeconds: -Infinity }, field: "timeoutSeconds" },
    { name: "pollIntervalSeconds NaN", options: { pollIntervalSeconds: Number.NaN }, field: "pollIntervalSeconds" },
    { name: "pollIntervalSeconds Infinity", options: { pollIntervalSeconds: Infinity }, field: "pollIntervalSeconds" },
    { name: "pollIntervalSeconds -Infinity", options: { pollIntervalSeconds: -Infinity }, field: "pollIntervalSeconds" },
];

const waitingCalls = [
    {
        name: "agent",
        run: (lusor: LusorClient, options: object) => lusor.agent({ prompt: "Open Settings" }, options),
    },
    {
        name: "scrape",
        run: (lusor: LusorClient, options: object) => lusor.scrape("app://settings", {}, options),
    },
    {
        name: "crawl",
        run: (lusor: LusorClient, options: object) => lusor.crawl("app://settings", {}, options),
    },
    {
        name: "interact",
        run: (lusor: LusorClient, options: object) => lusor.interact("app://settings", { prompt: "Open General" }, options),
    },
    {
        name: "interact scrape form",
        run: (lusor: LusorClient, options: object) => lusor.interact("app://settings", {}, options),
    },
];

describe.each(waitingCalls)("$name() wait options", ({ run }) => {
    test.each(invalidOptions)("$name is rejected before any request is sent", async ({ options, field }) => {
        const { lusor, requests } = client();
        const error = await run(lusor, options).then(
            () => {
                throw new Error("expected a rejection");
            },
            (reason: Error) => reason,
        );
        expect(error).toBeInstanceOf(LusorError);
        expect(error.message).toContain(field);
        expect(requests()).toBe(0);
    });
});

describe("valid wait options still wait as documented", () => {
    test.each([
        { name: "timeoutSeconds 0", options: { timeoutSeconds: 0 } },
        { name: "timeoutSeconds Infinity", options: { timeoutSeconds: Infinity } },
        { name: "pollIntervalSeconds 0 keeps the one-second floor", options: { pollIntervalSeconds: 0 } },
        { name: "pollIntervalSeconds negative keeps the one-second floor", options: { pollIntervalSeconds: -3 } },
    ])("$name", async ({ options }) => {
        const { lusor, requests } = client();
        const doc = await lusor.scrape("app://settings", {}, options);
        expect(doc.markdown).toBe("# Settings");
        expect(requests()).toBe(2);
    });
});
