import { afterEach, describe, expect, test } from "bun:test";
import { resolve } from "node:path";

const CLI_DIR = resolve(import.meta.dir, "..");
const TASK_ID = "task_abc123";

type Reply = { status: number; body: unknown };
const COMMANDS: { name: string; path: string; argv: string[] }[] = [
  { name: "run", path: "/v1/agent", argv: ["run", "Turn on Wi-Fi"] },
  { name: "scrape", path: "/v1/scrape", argv: ["scrape", "app://settings"] },
  { name: "crawl", path: "/v1/crawl", argv: ["crawl", "app://settings"] },
];

let server: ReturnType<typeof Bun.serve> | undefined;
afterEach(() => {
  server?.stop(true);
  server = undefined;
});

/** Run the real CLI against a fake Lusor API that answers the start with `start` and every status read with `read`. */
async function runCloud(argv: readonly string[], start: Reply, read: Reply) {
  const requests: string[] = [];
  server = Bun.serve({
    port: 0,
    fetch(request) {
      requests.push(`${request.method} ${new URL(request.url).pathname}`);
      const reply = request.method === "POST" ? start : read;
      return reply.body === undefined ? new Response(null, { status: reply.status }) : Response.json(reply.body, { status: reply.status });
    },
  });
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  env.LUSOR_API_KEY = "lusor_test_key";
  env.LUSOR_API_URL = `http://127.0.0.1:${server.port}`;
  const proc = Bun.spawn(["bun", "run", "src/cli.ts", ...argv, "--cloud"], { cwd: CLI_DIR, env, stdout: "pipe", stderr: "pipe" });
  const [exitCode, stdout] = await Promise.all([proc.exited, new Response(proc.stdout).text()]);
  return { exitCode, body: JSON.parse(stdout) as Record<string, unknown>, requests };
}

const accepted: Reply = { status: 202, body: { success: true, id: TASK_ID } };
const completed: Reply = { status: 200, body: { success: true, id: TASK_ID, status: "completed", data: [], metadata: { scrapeId: TASK_ID } } };

describe.each(COMMANDS)("lusor $name --cloud after the task was accepted", ({ path, argv }) => {
  test("a refused status read exits 1 and names the task and where to read it", async () => {
    const { exitCode, body, requests } = await runCloud(argv, accepted, { status: 404, body: { error: "not_found", message: "No such task" } });
    expect(exitCode).toBe(1);
    expect(body.success).toBe(false);
    expect(body.error).toContain(TASK_ID);
    expect(body.error).toContain("not_found: No such task");
    expect(body.error).toContain(`GET ${path}/${TASK_ID}`);
    expect(requests).toEqual([`POST ${path}`, `GET ${path}/${TASK_ID}`]);
  });

  test("a status read the server fails exits 1 and names the task", async () => {
    const { exitCode, body, requests } = await runCloud(argv, accepted, { status: 500, body: { error: "internal_error", message: "boom" } });
    expect(exitCode).toBe(1);
    expect(body.error).toContain(TASK_ID);
    expect(body.error).toContain("internal_error: boom");
    expect(requests).toEqual([`POST ${path}`, `GET ${path}/${TASK_ID}`]);
  });

  test.each([
    ["no id", { success: true }],
    ["a blank id", { success: true, id: "  " }],
    ["null", null],
    ["no body", undefined],
  ])("a start that brings %s exits 1 without reading a status", async (_name, started) => {
    const { exitCode, body, requests } = await runCloud(argv, { status: 202, body: started }, completed);
    expect(exitCode).toBe(1);
    expect(body.success).toBe(false);
    expect(body.error).toContain("do not start it again");
    expect(requests).toEqual([`POST ${path}`]);
  });

  test("a refused start still exits 2 with the API's own error", async () => {
    const { exitCode, body, requests } = await runCloud(argv, { status: 400, body: { error: "bad_request", message: "No such app" } }, completed);
    expect(exitCode).toBe(2);
    expect(body).toEqual({ success: false, error: "bad_request: No such app" });
    expect(requests).toEqual([`POST ${path}`]);
  });

  test("a completed task still exits 0 with its result", async () => {
    const { exitCode, body, requests } = await runCloud(argv, accepted, completed);
    expect(exitCode).toBe(0);
    expect(body.success).not.toBe(false);
    expect(JSON.stringify(body)).toContain(TASK_ID);
    expect(requests).toEqual([`POST ${path}`, `GET ${path}/${TASK_ID}`]);
  });
});
