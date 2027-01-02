import { afterEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CLI_DIR = resolve(import.meta.dir, "..");
const FAKE_LOCAL_ID = `local-${randomUUID()}`;
const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "lusor-cli-direct-file-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function parseErrorOutput(stdout: string): { success: boolean; error: string } {
  const parsed: unknown = JSON.parse(stdout);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("success" in parsed) ||
    typeof parsed.success !== "boolean" ||
    !("error" in parsed) ||
    typeof parsed.error !== "string"
  ) {
    throw new Error(`Expected { success: boolean, error: string }, got: ${stdout}`);
  }
  return { success: parsed.success, error: parsed.error };
}

async function runCli(
  argv: string[],
  options: { stdin?: string; env?: Record<string, string | undefined> } = {},
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  if (options.env) {
    for (const [k, v] of Object.entries(options.env)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  }
  const proc = Bun.spawn(["bun", "run", "src/cli.ts", ...argv], {
    cwd: CLI_DIR,
    env,
    stdin: options.stdin !== undefined ? Buffer.from(options.stdin, "utf8") : undefined,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

describe("lusor cli interact --direct-file and PowerShell JSON guidance", () => {
  test("--help documents --direct-file", async () => {
    const { exitCode, stdout } = await runCli(["--help"]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("--direct-file <path");
  });

  test("--direct includes PowerShell quote-stripping hint on malformed JSON", async () => {
    const res = await runCli(["interact", "--direct", "[{type:state}]", "--cloud"], {
      env: { LUSOR_API_KEY: "test-api-key", LUSOR_NO_STAR_NUDGE: "1" },
    });
    expect(res.exitCode).toBe(2);
    const parsed = parseErrorOutput(res.stdout);
    expect(parsed.success).toBe(false);
    expect(parsed.error).toContain("bad_request: --direct must be JSON");
    expect(parsed.error).toContain("PowerShell");
    expect(parsed.error).toContain("--direct-file");
  });

  test("--cloud reads --direct-file from disk and stdin and posts parsed JSON", async () => {
    const dir = makeTempDir();
    const jsonPath = join(dir, "actions.json");
    const actions = [{ type: "state" }, { type: "tap", ref: "e0", seq: 1 }];
    writeFileSync(jsonPath, `\uFEFF${JSON.stringify(actions, null, 2)}\r\n`, "utf8");

    const received: Array<{ method: string; path: string; body: unknown }> = [];
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (req.method === "POST") {
          const body = await req.json();
          received.push({ method: req.method, path: url.pathname, body });
          const id = url.pathname === "/v1/interact" ? "sess-direct-1" : url.pathname.split("/").at(-1);
          return Response.json({ id, status: "processing" });
        }
        if (req.method === "GET" && url.pathname.startsWith("/v1/interact/")) {
          return Response.json({ id: url.pathname.split("/").at(-1), status: "completed", output: "ok", error: null });
        }
        return new Response("not found", { status: 404 });
      },
    });

    try {
      const apiEnv = {
        LUSOR_API_URL: `http://127.0.0.1:${server.port}`,
        LUSOR_API_KEY: "test-api-key",
        LUSOR_NO_STAR_NUDGE: "1",
      };

      const fileRes = await runCli(["interact", "--direct-file", jsonPath, "--cloud"], { env: apiEnv });
      expect(fileRes.exitCode).toBe(0);
      expect(received[0]).toEqual({
        method: "POST",
        path: "/v1/interact",
        body: { direct: actions },
      });

      const stdinAction = { type: "screenshot" };
      const stdinRes = await runCli(["interact", "--id", "sess-direct-1", "--direct-file", "-", "--cloud"], {
        env: apiEnv,
        stdin: `\uFEFF${JSON.stringify(stdinAction)}\n`,
      });
      expect(stdinRes.exitCode).toBe(0);
      expect(received[1]).toEqual({
        method: "POST",
        path: "/v1/interact/sess-direct-1",
        body: { direct: stdinAction },
      });
    } finally {
      server.stop(true);
    }
  });

  test("local mode validates and forwards --direct-file to lusor-local", async () => {
    const dir = makeTempDir();
    const artifacts = join(dir, "artifacts");
    const okStdin = await runCli(
      ["interact", "--id", FAKE_LOCAL_ID, "--artifacts", artifacts, "--direct-file", "-"],
      { stdin: '[{"type":"state"}]' },
    );
    expect(okStdin.exitCode).toBe(2);
    expect(JSON.parse(okStdin.stdout)).toMatchObject({
      success: false,
      error: expect.stringContaining("not_found:"),
    });

    const badJson = await runCli(["interact", "--direct-file", "-"], {
      stdin: "[{type:state}]",
    });
    expect(badJson.exitCode).toBe(2);
    expect(JSON.parse(badJson.stdout)).toMatchObject({
      success: false,
      error: expect.stringContaining("bad_request: --direct-file must be JSON"),
    });

    const screenshotTree = await runCli(["interact", "--direct-file", "-", "--read", "tree"], {
      stdin: '[{"type":"screenshot"}]',
    });
    expect(screenshotTree.exitCode).toBe(2);
    expect(JSON.parse(screenshotTree.stdout)).toMatchObject({
      success: false,
      error: expect.stringContaining("unsupported_option:"),
    });
  });
});
