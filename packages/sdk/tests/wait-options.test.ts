import { describe, expect, test } from "bun:test";
import LusorClient, { LusorError } from "../src/index.js";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const invalidOptions = [
    { name: "negative timeout", options: { timeoutSeconds: -1 } },
    { name: "NaN timeout", options: { timeoutSeconds: Number.NaN } },
    { name: "negative infinity timeout", options: { timeoutSeconds: -Infinity } },
    { name: "NaN poll interval", options: { pollIntervalSeconds: Number.NaN } },
    { name: "infinite poll interval", options: { pollIntervalSeconds: Infinity } },
    { name: "negative infinity poll interval", options: { pollIntervalSeconds: -Infinity } },
];

const waitingCalls: { name: string; run: (client: LusorClient, options: any) => Promise<unknown> }[] = [
    { name: "agent", run: (client, options) => client.agent({ prompt: "What is on screen?" }, options) },
    { name: "scrape", run: (client, options) => client.scrape("app://settings", {}, options) },
    { name: "crawl", run: (client, options) => client.crawl("app://settings", {}, options) },
    {
        name: "interact by address",
        run: (client, options) => client.interact("app://settings", { prompt: "Open settings" }, options),
    },
    { name: "interact by id", run: (client, options) => client.interact("task-1", { prompt: "Open settings" }, options) },
    {
        name: "interact direct",
        run: (client, options) => client.interact({ device: "device-1", direct: [{ type: "home" }] }, options),
    },
    { name: "interact as scrape", run: (client, options) => client.interact("app://settings", {}, options) },
];

describe.each(waitingCalls)("$name wait options", ({ run }) => {
    test.each(invalidOptions)("rejects $name before sending a request", async ({ options }) => {
        const sent: string[] = [];
        const client = new LusorClient({
            apiKey: "test",
            baseUrl: "http://lusor.test",
            fetch: (async (url: unknown, init?: RequestInit) => {
                sent.push(`${init?.method} ${String(url)}`);
                throw new Error("request sent");
            }) as typeof fetch,
        });
        const error = await run(client, options).then(
            () => null,
            (reason: unknown) => reason,
        );
        expect(error).toBeInstanceOf(LusorError);
        expect(sent).toEqual([]);
    });
});

test("accepts valid wait options and still polls", async () => {
    const sent: string[] = [];
    const client = new LusorClient({
        apiKey: "test",
        baseUrl: "http://lusor.test",
        fetch: (async (url: unknown, init?: RequestInit) => {
            sent.push(`${init?.method} ${String(url)}`);
            if (init?.method === "POST") return json({ success: true, id: "task-1", status: "processing" });
            return json({
                success: true,
                id: "task-1",
                status: "completed",
                markdown: "# Settings",
                metadata: { scrapeId: "task-1" },
            });
        }) as typeof fetch,
    });
    const result = await client.scrape("app://settings", {}, { timeoutSeconds: 0, pollIntervalSeconds: -5 });
    expect(result.metadata.scrapeId).toBe("task-1");
    expect(sent.length).toBe(2);
});
