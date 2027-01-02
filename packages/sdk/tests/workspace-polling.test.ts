import { expect, test } from "bun:test";
import LusorClient from "../src/index.js";

const workspaceId = "00000000-0000-4000-8000-000000000001";

for (const method of ["scrape", "crawl", "interact"] as const) {
    for (const timeoutSeconds of [30, 0]) {
        test(`${method} preserves the workspace when polling with timeoutSeconds=${timeoutSeconds}`, async () => {
            const requests: string[] = [];
            const fetchFn = async (url: string, init?: RequestInit) => {
                if (init?.method === "POST") {
                    expect(JSON.parse(init.body as string).workspaceId).toBe(workspaceId);
                    return Response.json({ success: true, id: "task-1", status: "processing" });
                }
                requests.push(url.toString());
                return Response.json({ success: true, status: "completed", metadata: { scrapeId: "task-1" } });
            };
            const client = new LusorClient({ apiKey: "test", baseUrl: "http://lusor.test", fetch: fetchFn as typeof fetch });
            await client[method]("app://settings", { workspaceId }, { timeoutSeconds });
            const endpoint = method === "interact" ? "scrape" : method;
            expect(requests).toEqual([`http://lusor.test/v1/${endpoint}/task-1?workspaceId=${workspaceId}`]);
        });
    }
}
