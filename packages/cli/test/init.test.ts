import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse as parseToml } from "smol-toml";
import { InitRefusal, runInit, runInitCommand, runInitRemove } from "../src/init.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "lusor-init-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("runInit", () => {
  test("configures all 4 clients in user scope with oauth and is idempotent on second run", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    const first = runInit({ all: true, homeDir: home, cwd, env: { PATH: "" } });
    expect(first.ok).toBe(true);
    expect(first.dryRun).toBe(false);
    expect(first.auth).toBe("oauth");
    expect(first.scope).toBe("user");
    expect(first.configured).toEqual(["claude-code", "cursor", "codex", "pi"]);
    expect(first.results.map((r) => r.status)).toEqual(["created", "created", "created", "created"]);
    expect(first.nextSteps.some((step) => step.includes("pi install npm:@lusor/pi-phone-use"))).toBe(true);

    expect(JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"))).toEqual({
      mcpServers: { lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" } },
    });
    expect(JSON.parse(readFileSync(join(home, ".cursor", "mcp.json"), "utf8"))).toEqual({
      mcpServers: { lusor: { url: "https://mcp.lusor.ai/mcp" } },
    });
    expect(parseToml(readFileSync(join(home, ".codex", "config.toml"), "utf8"))).toEqual({
      mcp_servers: { lusor: { url: "https://mcp.lusor.ai/mcp" } },
    });
    expect(JSON.parse(readFileSync(join(home, ".pi", "agent", "mcp.json"), "utf8"))).toEqual({
      mcpServers: { lusor: { url: "https://mcp.lusor.ai/mcp" } },
    });

    const second = runInit({ all: true, homeDir: home, cwd, env: { PATH: "" } });
    expect(second.ok).toBe(true);
    expect(second.results.map((r) => r.status)).toEqual(["unchanged", "unchanged", "unchanged", "unchanged"]);
  });

  test("supports --dry-run without writing any files", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    const report = runInit({ all: true, dryRun: true, homeDir: home, cwd, env: { PATH: "" } });
    expect(report.ok).toBe(true);
    expect(report.dryRun).toBe(true);
    expect(report.results.map((r) => r.status)).toEqual([
      "would_create",
      "would_create",
      "would_create",
      "would_create",
    ]);
    expect(existsSync(join(home, ".claude.json"))).toBe(false);
    expect(existsSync(join(home, ".cursor", "mcp.json"))).toBe(false);
    expect(existsSync(join(home, ".codex", "config.toml"))).toBe(false);
    expect(existsSync(join(home, ".pi", "agent", "mcp.json"))).toBe(false);
  });

  test("writes env var references in api-key mode and never writes literal secrets to disk", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const secretKey = "lusor_live_do_not_write_to_disk_42";

    const report = runInit({
      all: true,
      auth: "api-key",
      scope: "project",
      homeDir: home,
      cwd,
      env: { PATH: "", LUSOR_API_KEY: secretKey },
    });

    expect(report.ok).toBe(true);
    expect(report.scope).toBe("project");
    expect(JSON.stringify(report)).not.toContain(secretKey);

    const claudeRaw = readFileSync(join(cwd, ".mcp.json"), "utf8");
    const cursorRaw = readFileSync(join(cwd, ".cursor", "mcp.json"), "utf8");
    const codexRaw = readFileSync(join(cwd, ".codex", "config.toml"), "utf8");
    const piRaw = readFileSync(join(cwd, ".pi", "mcp.json"), "utf8");

    for (const raw of [claudeRaw, cursorRaw, codexRaw, piRaw]) {
      expect(raw).not.toContain(secretKey);
    }

    expect(JSON.parse(claudeRaw)).toEqual({
      mcpServers: {
        lusor: {
          type: "http",
          url: "https://mcp.lusor.ai/mcp",
          headers: { Authorization: "Bearer ${LUSOR_API_KEY}" },
        },
      },
    });
    expect(JSON.parse(cursorRaw)).toEqual({
      mcpServers: {
        lusor: {
          url: "https://mcp.lusor.ai/mcp",
          headers: { Authorization: "Bearer ${env:LUSOR_API_KEY}" },
        },
      },
    });
    expect(parseToml(codexRaw)).toEqual({
      mcp_servers: {
        lusor: {
          url: "https://mcp.lusor.ai/mcp",
          bearer_token_env_var: "LUSOR_API_KEY",
        },
      },
    });
    expect(JSON.parse(piRaw)).toEqual({
      mcpServers: {
        lusor: {
          url: "https://mcp.lusor.ai/mcp",
          headers: { Authorization: "Bearer ${LUSOR_API_KEY}" },
        },
      },
    });
  });

  test("preserves existing JSON keys/servers and TOML comments/sections when updating", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify(
        {
          numStartups: 12,
          theme: "dark",
          mcpServers: {
            other: { type: "http", url: "https://other.example/mcp" },
          },
        },
        null,
        2,
      ),
    );

    mkdirSync(join(home, ".codex"), { recursive: true });
    const initialCodexToml = [
      "# Top comment preserved",
      'model = "gpt-5"',
      "",
      "[mcp_servers.other]",
      'url = "https://other.example/mcp"',
      "",
      "# Section comment before lusor",
      "[mcp_servers.lusor]",
      'url = "https://mcp.lusor.ai/mcp"',
      "",
      "# Section comment for profiles",
      "[profiles.fast]",
      'approval_policy = "never"',
      "",
    ].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), initialCodexToml);

    const updated = runInit({
      clients: ["claude-code", "codex"],
      auth: "api-key",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });

    expect(updated.ok).toBe(true);
    expect(updated.results.map((r) => r.status)).toEqual(["updated", "updated"]);

    const claudeParsed = JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"));
    expect(claudeParsed.numStartups).toBe(12);
    expect(claudeParsed.theme).toBe("dark");
    expect(claudeParsed.mcpServers.other).toEqual({ type: "http", url: "https://other.example/mcp" });
    expect(claudeParsed.mcpServers.lusor.type).toBe("http");

    const codexRaw = readFileSync(join(home, ".codex", "config.toml"), "utf8");
    expect(codexRaw).toContain("# Top comment preserved");
    expect(codexRaw).toContain("# Section comment before lusor");
    expect(codexRaw).toContain("# Section comment for profiles");
    expect(parseToml(codexRaw)).toEqual({
      model: "gpt-5",
      mcp_servers: {
        other: { url: "https://other.example/mcp" },
        lusor: { url: "https://mcp.lusor.ai/mcp", bearer_token_env_var: "LUSOR_API_KEY" },
      },
      profiles: {
        fast: { approval_policy: "never" },
      },
    });

    const backToOauth = runInit({
      clients: ["codex"],
      auth: "oauth",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(backToOauth.ok).toBe(true);
    expect(backToOauth.results[0]?.status).toBe("updated");
    const codexOauth = parseToml(readFileSync(join(home, ".codex", "config.toml"), "utf8"));
    expect(codexOauth).toEqual({
      model: "gpt-5",
      mcp_servers: {
        other: { url: "https://other.example/mcp" },
        lusor: { url: "https://mcp.lusor.ai/mcp" },
      },
      profiles: {
        fast: { approval_policy: "never" },
      },
    });
  });

  test("refuses to overwrite malformed JSON or TOML files without leaking parser excerpts", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const jsonFixture = "malformed-json-fixture-val";
    const tomlFixture = "malformed-toml-fixture-val";
    const badJson = `{ "token": "${jsonFixture}" `;
    const badToml = `[mcp_servers.lusor\nvalue = "${tomlFixture}"\nurl = `;

    writeFileSync(join(home, ".claude.json"), badJson);
    mkdirSync(join(home, ".codex"), { recursive: true });
    writeFileSync(join(home, ".codex", "config.toml"), badToml);

    for (const dryRun of [false, true]) {
      const report = runInit({
        clients: ["claude-code", "codex"],
        dryRun,
        homeDir: home,
        cwd,
        env: { PATH: "" },
      });

      expect(report.ok).toBe(false);
      expect(report.configured).toEqual([]);
      expect(report.results.map((r) => r.status)).toEqual(["error", "error"]);
      expect(report.results[0]?.error).toBe("Malformed JSON config; file left unchanged");
      expect(report.results[1]?.error).toBe("Malformed TOML config; file left unchanged");

      const serialized = JSON.stringify(report);
      expect(serialized).not.toContain(jsonFixture);
      expect(serialized).not.toContain(tomlFixture);
      expect(readFileSync(join(home, ".claude.json"), "utf8")).toBe(badJson);
      expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(badToml);
    }
  });

  test("preserves unrelated per-server settings, custom JSON headers, and TOML comments; refuses non-patchable TOML forms", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify(
        {
          mcpServers: {
            lusor: {
              type: "http",
              url: "https://old.lusor.example/mcp",
              timeout: 45,
              disabled: false,
              env: { CUSTOM_FLAG: "1" },
              trust: true,
              headers: {
                Authorization: "Bearer ${LUSOR_API_KEY}",
                "X-Custom-Header": "keep-me",
              },
            },
          },
        },
        null,
        2,
      ),
    );
    mkdirSync(join(home, ".cursor"), { recursive: true });
    writeFileSync(
      join(home, ".cursor", "mcp.json"),
      JSON.stringify(
        {
          mcpServers: {
            lusor: {
              url: "https://mcp.lusor.ai/mcp",
              timeout: 30,
              headers: { Authorization: "Bearer ${env:LUSOR_API_KEY}" },
            },
          },
        },
        null,
        2,
      ),
    );
    mkdirSync(join(home, ".codex"), { recursive: true });
    writeFileSync(
      join(home, ".codex", "config.toml"),
      [
        "# Keep top comment",
        'model = "gpt-5"',
        "",
        "# Keep lusor header comment",
        "[mcp_servers.lusor]",
        'url = "https://old.lusor.example/mcp"',
        "enabled = true",
        "startup_timeout_sec = 30",
        "tool_timeout_sec = 120",
        "",
        "# Keep footer comment",
        "[profiles.fast]",
        'approval_policy = "never"',
        "",
      ].join("\n"),
    );

    const toOauth = runInit({
      clients: ["claude-code", "cursor", "codex"],
      auth: "oauth",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(toOauth.ok).toBe(true);
    expect(toOauth.results.map((r) => r.status)).toEqual(["updated", "updated", "updated"]);

    expect(JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"))).toEqual({
      mcpServers: {
        lusor: {
          type: "http",
          url: "https://mcp.lusor.ai/mcp",
          timeout: 45,
          disabled: false,
          env: { CUSTOM_FLAG: "1" },
          trust: true,
          headers: { "X-Custom-Header": "keep-me" },
        },
      },
    });
    expect(JSON.parse(readFileSync(join(home, ".cursor", "mcp.json"), "utf8"))).toEqual({
      mcpServers: {
        lusor: {
          url: "https://mcp.lusor.ai/mcp",
          timeout: 30,
        },
      },
    });

    const codexOauthRaw = readFileSync(join(home, ".codex", "config.toml"), "utf8");
    expect(codexOauthRaw).toContain("# Keep top comment");
    expect(codexOauthRaw).toContain("# Keep lusor header comment");
    expect(codexOauthRaw).toContain("# Keep footer comment");
    expect(parseToml(codexOauthRaw)).toEqual({
      model: "gpt-5",
      mcp_servers: {
        lusor: {
          url: "https://mcp.lusor.ai/mcp",
          enabled: true,
          startup_timeout_sec: 30,
          tool_timeout_sec: 120,
        },
      },
      profiles: { fast: { approval_policy: "never" } },
    });

    const toApiKey = runInit({
      clients: ["claude-code", "codex"],
      auth: "api-key",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(toApiKey.ok).toBe(true);
    expect(JSON.parse(readFileSync(join(home, ".claude.json"), "utf8")).mcpServers.lusor).toEqual({
      type: "http",
      url: "https://mcp.lusor.ai/mcp",
      timeout: 45,
      disabled: false,
      env: { CUSTOM_FLAG: "1" },
      trust: true,
      headers: {
        "X-Custom-Header": "keep-me",
        Authorization: "Bearer ${LUSOR_API_KEY}",
      },
    });

    const codexApiRaw = readFileSync(join(home, ".codex", "config.toml"), "utf8");
    expect(codexApiRaw).toContain("# Keep top comment");
    expect(codexApiRaw).toContain("# Keep lusor header comment");
    expect(codexApiRaw).toContain("# Keep footer comment");
    expect(parseToml(codexApiRaw)).toEqual({
      model: "gpt-5",
      mcp_servers: {
        lusor: {
          url: "https://mcp.lusor.ai/mcp",
          enabled: true,
          startup_timeout_sec: 30,
          tool_timeout_sec: 120,
          bearer_token_env_var: "LUSOR_API_KEY",
        },
      },
      profiles: { fast: { approval_policy: "never" } },
    });

    const repeatApiKey = runInit({
      clients: ["codex"],
      auth: "api-key",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(repeatApiKey.results[0]?.status).toBe("unchanged");

    const inlineToml = [
      "# Important user comment",
      'mcp_servers.lusor = { url = "https://old.lusor.example/mcp", enabled = true }',
      "",
    ].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), inlineToml);

    const inlineResult = runInit({
      clients: ["codex"],
      auth: "api-key",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(inlineResult.ok).toBe(false);
    expect(inlineResult.results[0]?.status).toBe("error");
    expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(inlineToml);

    const dottedToml = [
      "# Keep dotted comment",
      'mcp_servers.lusor.url = "https://old.lusor.example/mcp"',
      "",
    ].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), dottedToml);

    const dottedResult = runInit({
      clients: ["codex"],
      auth: "oauth",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(dottedResult.ok).toBe(false);
    expect(dottedResult.results[0]?.status).toBe("error");
    expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(dottedToml);
  });

  test("strips Codex Authorization from http_headers subtable while preserving unrelated headers and comments", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const secretToken = "lusor_live_codex_header_secret_99";

    mkdirSync(join(home, ".codex"), { recursive: true });
    const initialToml = [
      "# Top comment",
      "[mcp_servers.lusor]",
      'url = "https://old-origin.lusor.example/mcp"',
      "enabled = true",
      "",
      "# Header subtable comment",
      "[mcp_servers.lusor.http_headers]",
      "# Keep trace header",
      `Authorization = "Bearer ${secretToken}"`,
      'X-Trace = "1"',
      "",
      "[profiles.fast]",
      'approval_policy = "never"',
      "",
    ].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), initialToml);

    const dryRun = runInit({
      clients: ["codex"],
      auth: "oauth",
      dryRun: true,
      homeDir: home,
      cwd,
      env: { PATH: "", LUSOR_MCP_URL: "https://new-origin.lusor.example/mcp" },
    });
    expect(dryRun.ok).toBe(true);
    expect(dryRun.results[0]?.status).toBe("would_update");
    expect(JSON.stringify(dryRun)).not.toContain(secretToken);
    expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(initialToml);

    const updated = runInit({
      clients: ["codex"],
      auth: "oauth",
      homeDir: home,
      cwd,
      env: { PATH: "", LUSOR_MCP_URL: "https://new-origin.lusor.example/mcp" },
    });
    expect(updated.ok).toBe(true);
    expect(updated.results[0]?.status).toBe("updated");
    expect(JSON.stringify(updated)).not.toContain(secretToken);

    const nextRaw = readFileSync(join(home, ".codex", "config.toml"), "utf8");
    expect(nextRaw).toContain("# Top comment");
    expect(nextRaw).toContain("# Header subtable comment");
    expect(nextRaw).toContain("# Keep trace header");
    expect(nextRaw).not.toContain(secretToken);
    expect(parseToml(nextRaw)).toEqual({
      mcp_servers: {
        lusor: {
          url: "https://new-origin.lusor.example/mcp",
          enabled: true,
          http_headers: { "X-Trace": "1" },
        },
      },
      profiles: { fast: { approval_policy: "never" } },
    });

    const second = runInit({
      clients: ["codex"],
      auth: "oauth",
      homeDir: home,
      cwd,
      env: { PATH: "", LUSOR_MCP_URL: "https://new-origin.lusor.example/mcp" },
    });
    expect(second.ok).toBe(true);
    expect(second.results[0]?.status).toBe("unchanged");
  });

  test("strips Codex Authorization from env_http_headers subtable in api-key mode and sets bearer_token_env_var", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    mkdirSync(join(home, ".codex"), { recursive: true });
    writeFileSync(
      join(home, ".codex", "config.toml"),
      [
        "# Keep top comment",
        "[mcp_servers.lusor]",
        'url = "https://mcp.lusor.ai/mcp"',
        "",
        "[mcp_servers.lusor.env_http_headers]",
        'authorization = "OLD_LUSOR_TOKEN"',
        "",
        "[profiles.fast]",
        'approval_policy = "never"',
        "",
      ].join("\n"),
    );

    const updated = runInit({
      clients: ["codex"],
      auth: "api-key",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(updated.ok).toBe(true);
    expect(updated.results[0]?.status).toBe("updated");

    const nextRaw = readFileSync(join(home, ".codex", "config.toml"), "utf8");
    expect(nextRaw).toContain("# Keep top comment");
    expect(nextRaw).not.toContain("OLD_LUSOR_TOKEN");
    expect(nextRaw).not.toContain("[mcp_servers.lusor.env_http_headers]");
    expect(parseToml(nextRaw)).toEqual({
      mcp_servers: {
        lusor: {
          url: "https://mcp.lusor.ai/mcp",
          bearer_token_env_var: "LUSOR_API_KEY",
        },
      },
      profiles: { fast: { approval_policy: "never" } },
    });

    const repeat = runInit({
      clients: ["codex"],
      auth: "api-key",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(repeat.ok).toBe(true);
    expect(repeat.results[0]?.status).toBe("unchanged");
  });

  test("refuses Codex inline table and dotted-key Authorization headers without echoing secrets or mutating config", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const secretToken = "lusor_live_inline_secret_do_not_echo";

    mkdirSync(join(home, ".codex"), { recursive: true });
    const inlineToml = [
      "[mcp_servers.lusor]",
      'url = "https://mcp.lusor.ai/mcp"',
      `http_headers = { Authorization = "Bearer ${secretToken}", X-Trace = "1" }`,
      "",
    ].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), inlineToml);

    let captured = "";
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      captured += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    }) as typeof process.stdout.write;
    try {
      expect(
        runInitCommand(["--client", "codex", "--auth", "oauth"], {
          homeDir: home,
          cwd,
          env: { PATH: "" },
        }),
      ).toBe(1);
    } finally {
      process.stdout.write = origWrite;
    }

    expect(captured).not.toContain(secretToken);
    const parsedOut = JSON.parse(captured);
    expect(parsedOut.ok).toBe(false);
    expect(parsedOut.results[0]?.status).toBe("error");
    expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(inlineToml);

    const dottedToml = [
      "[mcp_servers.lusor]",
      'url = "https://mcp.lusor.ai/mcp"',
      `http_headers.Authorization = "Bearer ${secretToken}"`,
      "",
    ].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), dottedToml);

    const dottedReport = runInit({
      clients: ["codex"],
      auth: "oauth",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(dottedReport.ok).toBe(false);
    expect(dottedReport.results[0]?.status).toBe("error");
    expect(JSON.stringify(dottedReport)).not.toContain(secretToken);
    expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(dottedToml);
  });

  test("refuses to overwrite symbolic links in normal and --dry-run modes", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const dotfilesDir = makeTempDir();

    const realClaude = join(dotfilesDir, "claude.json");
    const realCodex = join(dotfilesDir, "codex.toml");
    writeFileSync(realClaude, JSON.stringify({ theme: "dark" }));
    writeFileSync(realCodex, 'model = "gpt-5"\n');

    const claudeLink = join(home, ".claude.json");
    symlinkSync(realClaude, claudeLink);

    mkdirSync(join(home, ".codex"), { recursive: true });
    const codexLink = join(home, ".codex", "config.toml");
    symlinkSync(realCodex, codexLink);

    mkdirSync(join(home, ".cursor"), { recursive: true });
    const danglingLink = join(home, ".cursor", "mcp.json");
    symlinkSync(join(dotfilesDir, "does-not-exist.json"), danglingLink);

    for (const dryRun of [false, true]) {
      const report = runInit({
        clients: ["claude-code", "codex", "cursor"],
        dryRun,
        homeDir: home,
        cwd,
        env: { PATH: "" },
      });

      expect(report.ok).toBe(false);
      expect(report.configured).toEqual([]);
      expect(report.results.map((r) => r.status)).toEqual(["error", "error", "error"]);
      for (const result of report.results) {
        expect(result.error).toBe("Refusing to overwrite symbolic link; edit the target file directly");
      }
    }

    expect(lstatSync(claudeLink).isSymbolicLink()).toBe(true);
    expect(lstatSync(codexLink).isSymbolicLink()).toBe(true);
    expect(lstatSync(danglingLink).isSymbolicLink()).toBe(true);
    expect(JSON.parse(readFileSync(realClaude, "utf8"))).toEqual({ theme: "dark" });
    expect(readFileSync(realCodex, "utf8")).toBe('model = "gpt-5"\n');
  });

  test("refuses non-loopback plaintext HTTP LUSOR_MCP_URL with exit code 2 and allows loopback HTTP", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    expect(() =>
      runInit({
        all: true,
        dryRun: true,
        homeDir: home,
        cwd,
        env: { PATH: "", LUSOR_MCP_URL: "http://mcp.insecure.example/mcp" },
      }),
    ).toThrow(InitRefusal);

    let captured = "";
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      captured += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    }) as typeof process.stdout.write;
    try {
      expect(
        runInitCommand(["--all", "--dry-run"], {
          homeDir: home,
          cwd,
          env: { PATH: "", LUSOR_MCP_URL: "http://mcp.insecure.example/mcp" },
        }),
      ).toBe(2);
      const parsed = JSON.parse(captured);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("https://");
    } finally {
      process.stdout.write = origWrite;
    }
    expect(existsSync(join(home, ".claude.json"))).toBe(false);

    const loopbackOk = runInit({
      clients: ["claude-code"],
      dryRun: true,
      homeDir: home,
      cwd,
      env: { PATH: "", LUSOR_MCP_URL: "http://127.0.0.1:8787/mcp" },
    });
    expect(loopbackOk.ok).toBe(true);
    expect(loopbackOk.mcpUrl).toBe("http://127.0.0.1:8787/mcp");

    const ipv6LoopbackOk = runInit({
      clients: ["claude-code"],
      dryRun: true,
      homeDir: home,
      cwd,
      env: { PATH: "", LUSOR_MCP_URL: "http://[::1]:8787/mcp" },
    });
    expect(ipv6LoopbackOk.ok).toBe(true);
    expect(ipv6LoopbackOk.mcpUrl).toBe("http://[::1]:8787/mcp");
  });

  test("auto-detects installed clients via config dir or PATH and handles none detected cleanly", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    const noneReport = runInit({ homeDir: home, cwd, env: { PATH: "" } });
    expect(noneReport.ok).toBe(true);
    expect(noneReport.detected).toEqual([]);
    expect(noneReport.configured).toEqual([]);
    expect(noneReport.results).toEqual([]);
    expect(noneReport.nextSteps.join(" ")).toContain("--all");

    mkdirSync(join(home, ".cursor"), { recursive: true });
    const fakeBinDir = makeTempDir();
    const fakePiBin = join(fakeBinDir, "pi");
    writeFileSync(fakePiBin, "#!/bin/sh\nexit 0\n");
    chmodSync(fakePiBin, 0o755);

    const detectedReport = runInit({ homeDir: home, cwd, env: { PATH: fakeBinDir }, platform: "linux" });
    expect(detectedReport.ok).toBe(true);
    expect(detectedReport.detected).toEqual(["cursor", "pi"]);
    expect(detectedReport.configured).toEqual(["cursor", "pi"]);
    expect(existsSync(join(home, ".cursor", "mcp.json"))).toBe(true);
    expect(existsSync(join(home, ".pi", "agent", "mcp.json"))).toBe(true);
    expect(existsSync(join(home, ".claude.json"))).toBe(false);
  });

  test("runInitCommand validates flags, claude alias, repeated --client, and exit codes", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    let captured = "";
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      captured += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    }) as typeof process.stdout.write;

    try {
      expect(runInitCommand(["--help"])).toBe(0);
      expect(captured).toContain("lusor init:");

      captured = "";
      expect(runInitCommand(["--client", "claude,cursor", "--client", "pi", "--dry-run"], { homeDir: home, cwd, env: { PATH: "" } })).toBe(0);
      const parsed = JSON.parse(captured);
      expect(parsed.configured).toEqual(["claude-code", "cursor", "pi"]);

      captured = "";
      expect(runInitCommand(["--client", "unknown-app"], { homeDir: home, cwd })).toBe(2);
      expect(JSON.parse(captured).success).toBe(false);

      captured = "";
      expect(runInitCommand(["--all", "--client", "pi"], { homeDir: home, cwd })).toBe(2);
      expect(JSON.parse(captured).success).toBe(false);

      captured = "";
      expect(runInitCommand(["--auth", "basic"], { homeDir: home, cwd })).toBe(2);
      expect(JSON.parse(captured).success).toBe(false);

      captured = "";
      expect(runInitCommand(["--scope", "global"], { homeDir: home, cwd })).toBe(2);
      expect(JSON.parse(captured).success).toBe(false);
    } finally {
      process.stdout.write = origWrite;
    }

    expect(() => runInit({ all: true, clients: ["pi"], homeDir: home, cwd })).toThrow(InitRefusal);
  });
});

describe("runInitRemove", () => {
  function writeJson(path: string, value: unknown): void {
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
  }

  test("removes lusor from Claude Code, Cursor, Codex, and Pi while preserving siblings and unrelated settings", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    writeJson(join(home, ".claude.json"), {
      numStartups: 12,
      theme: "dark",
      mcpServers: {
        other: { type: "http", url: "https://other.example/mcp" },
        lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" },
      },
    });
    mkdirSync(join(home, ".cursor"), { recursive: true });
    writeJson(join(home, ".cursor", "mcp.json"), {
      mcpServers: {
        sibling: { url: "https://sibling.example/mcp" },
        lusor: { url: "https://mcp.lusor.ai/mcp", timeout: 30 },
      },
    });
    mkdirSync(join(home, ".codex"), { recursive: true });
    const codexToml = [
      "# Top comment preserved",
      'model = "gpt-5"',
      "",
      "[mcp_servers.other]",
      'url = "https://other.example/mcp"',
      "",
      "# Section comment before lusor",
      "[mcp_servers.lusor]",
      'url = "https://mcp.lusor.ai/mcp"',
      "enabled = true",
      "",
      "[mcp_servers.lusor.http_headers]",
      'X-Trace = "1"',
      "",
      "# Section comment for profiles",
      "[profiles.fast]",
      'approval_policy = "never"',
      "",
    ].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), codexToml);
    mkdirSync(join(home, ".pi", "agent"), { recursive: true });
    writeJson(join(home, ".pi", "agent", "mcp.json"), {
      mcpServers: {
        keep: { url: "https://keep.example/mcp" },
        lusor: { url: "https://mcp.lusor.ai/mcp", headers: { Authorization: "Bearer ${LUSOR_API_KEY}" } },
      },
    });

    const report = runInitRemove({ all: true, homeDir: home, cwd, env: { PATH: "" } });
    expect(report.ok).toBe(true);
    expect(report.action).toBe("remove");
    expect(report.dryRun).toBe(false);
    expect(report.scope).toBe("user");
    expect(report.removed).toEqual(["claude-code", "cursor", "codex", "pi"]);
    expect(report.results.map((r) => r.status)).toEqual(["removed", "removed", "removed", "removed"]);

    expect(JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"))).toEqual({
      numStartups: 12,
      theme: "dark",
      mcpServers: {
        other: { type: "http", url: "https://other.example/mcp" },
      },
    });
    expect(JSON.parse(readFileSync(join(home, ".cursor", "mcp.json"), "utf8"))).toEqual({
      mcpServers: {
        sibling: { url: "https://sibling.example/mcp" },
      },
    });

    const nextCodex = readFileSync(join(home, ".codex", "config.toml"), "utf8");
    expect(nextCodex).toContain("# Top comment preserved");
    expect(nextCodex).toContain("# Section comment for profiles");
    expect(nextCodex).not.toContain("[mcp_servers.lusor]");
    expect(nextCodex).not.toContain("mcp_servers.lusor");
    expect(parseToml(nextCodex)).toEqual({
      model: "gpt-5",
      mcp_servers: {
        other: { url: "https://other.example/mcp" },
      },
      profiles: {
        fast: { approval_policy: "never" },
      },
    });

    expect(JSON.parse(readFileSync(join(home, ".pi", "agent", "mcp.json"), "utf8"))).toEqual({
      mcpServers: {
        keep: { url: "https://keep.example/mcp" },
      },
    });

    const second = runInitRemove({ all: true, homeDir: home, cwd, env: { PATH: "" } });
    expect(second.ok).toBe(true);
    expect(second.removed).toEqual([]);
    expect(second.results.map((r) => r.status)).toEqual([
      "not_configured",
      "not_configured",
      "not_configured",
      "not_configured",
    ]);
  });

  test("dry-run reports would_remove and leaves files byte-for-byte unchanged", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    const claudeRaw = `${JSON.stringify(
      {
        theme: "dark",
        mcpServers: { lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" } },
      },
      null,
      2,
    )}\n`;
    writeFileSync(join(home, ".claude.json"), claudeRaw);
    mkdirSync(join(home, ".cursor"), { recursive: true });
    const cursorRaw = `${JSON.stringify({ mcpServers: { lusor: { url: "https://mcp.lusor.ai/mcp" } } }, null, 2)}\n`;
    writeFileSync(join(home, ".cursor", "mcp.json"), cursorRaw);
    mkdirSync(join(home, ".codex"), { recursive: true });
    const codexRaw = [
      "# Keep me",
      "[mcp_servers.lusor]",
      'url = "https://mcp.lusor.ai/mcp"',
      "",
    ].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), codexRaw);
    mkdirSync(join(home, ".pi", "agent"), { recursive: true });
    const piRaw = `${JSON.stringify({ mcpServers: { lusor: { url: "https://mcp.lusor.ai/mcp" } } }, null, 2)}\n`;
    writeFileSync(join(home, ".pi", "agent", "mcp.json"), piRaw);

    const report = runInitRemove({ all: true, dryRun: true, homeDir: home, cwd, env: { PATH: "" } });
    expect(report.ok).toBe(true);
    expect(report.dryRun).toBe(true);
    expect(report.action).toBe("remove");
    expect(report.removed).toEqual(["claude-code", "cursor", "codex", "pi"]);
    expect(report.results.map((r) => r.status)).toEqual([
      "would_remove",
      "would_remove",
      "would_remove",
      "would_remove",
    ]);

    expect(readFileSync(join(home, ".claude.json"), "utf8")).toBe(claudeRaw);
    expect(readFileSync(join(home, ".cursor", "mcp.json"), "utf8")).toBe(cursorRaw);
    expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(codexRaw);
    expect(readFileSync(join(home, ".pi", "agent", "mcp.json"), "utf8")).toBe(piRaw);
  });

  test("reports not_configured when config is missing or has no lusor entry and creates no files", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    writeJson(join(home, ".claude.json"), {
      theme: "dark",
      mcpServers: { other: { type: "http", url: "https://other.example/mcp" } },
    });
    mkdirSync(join(home, ".codex"), { recursive: true });
    const codexRaw = ['# Unrelated', 'model = "gpt-5"', "", "[profiles.fast]", 'approval_policy = "never"', ""].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), codexRaw);

    const report = runInitRemove({ all: true, homeDir: home, cwd, env: { PATH: "" } });
    expect(report.ok).toBe(true);
    expect(report.removed).toEqual([]);
    expect(report.results.map((r) => r.status)).toEqual([
      "not_configured",
      "not_configured",
      "not_configured",
      "not_configured",
    ]);

    expect(JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"))).toEqual({
      theme: "dark",
      mcpServers: { other: { type: "http", url: "https://other.example/mcp" } },
    });
    expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(codexRaw);
    expect(existsSync(join(home, ".cursor", "mcp.json"))).toBe(false);
    expect(existsSync(join(home, ".pi", "agent", "mcp.json"))).toBe(false);
    expect(existsSync(join(cwd, ".mcp.json"))).toBe(false);
  });

  test("honors --scope project and --scope user independently", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    writeJson(join(home, ".claude.json"), {
      mcpServers: { lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" } },
    });
    writeJson(join(cwd, ".mcp.json"), {
      mcpServers: {
        other: { type: "http", url: "https://other.example/mcp" },
        lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" },
      },
    });
    mkdirSync(join(home, ".cursor"), { recursive: true });
    writeJson(join(home, ".cursor", "mcp.json"), {
      mcpServers: { lusor: { url: "https://mcp.lusor.ai/mcp" } },
    });
    mkdirSync(join(cwd, ".cursor"), { recursive: true });
    writeJson(join(cwd, ".cursor", "mcp.json"), {
      mcpServers: { lusor: { url: "https://mcp.lusor.ai/mcp" } },
    });

    const projectReport = runInitRemove({
      clients: ["claude-code", "cursor"],
      scope: "project",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(projectReport.ok).toBe(true);
    expect(projectReport.scope).toBe("project");
    expect(projectReport.removed).toEqual(["claude-code", "cursor"]);
    expect(JSON.parse(readFileSync(join(cwd, ".mcp.json"), "utf8"))).toEqual({
      mcpServers: { other: { type: "http", url: "https://other.example/mcp" } },
    });
    expect(JSON.parse(readFileSync(join(cwd, ".cursor", "mcp.json"), "utf8"))).toEqual({
      mcpServers: {},
    });
    expect(JSON.parse(readFileSync(join(home, ".claude.json"), "utf8")).mcpServers.lusor).toEqual({
      type: "http",
      url: "https://mcp.lusor.ai/mcp",
    });
    expect(JSON.parse(readFileSync(join(home, ".cursor", "mcp.json"), "utf8")).mcpServers.lusor).toEqual({
      url: "https://mcp.lusor.ai/mcp",
    });

    const userReport = runInitRemove({
      clients: ["claude-code", "cursor"],
      scope: "user",
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(userReport.ok).toBe(true);
    expect(userReport.scope).toBe("user");
    expect(userReport.removed).toEqual(["claude-code", "cursor"]);
    expect(JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"))).toEqual({
      mcpServers: {},
    });
    expect(JSON.parse(readFileSync(join(home, ".cursor", "mcp.json"), "utf8"))).toEqual({
      mcpServers: {},
    });
  });

  test("supports --client and --all, and auto-detects project config files that install detection would miss", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    writeJson(join(cwd, ".mcp.json"), {
      mcpServers: { lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" } },
    });
    mkdirSync(join(cwd, ".pi"), { recursive: true });
    writeJson(join(cwd, ".pi", "mcp.json"), {
      mcpServers: { lusor: { url: "https://mcp.lusor.ai/mcp" } },
    });
    const autoProject = runInitRemove({ scope: "project", homeDir: home, cwd, env: { PATH: "" } });
    expect(autoProject.ok).toBe(true);
    expect(autoProject.detected).toEqual(["claude-code", "pi"]);
    expect(autoProject.removed).toEqual(["claude-code", "pi"]);
    expect(existsSync(join(cwd, ".cursor", "mcp.json"))).toBe(false);

    mkdirSync(join(home, ".cursor"), { recursive: true });
    writeJson(join(home, ".cursor", "mcp.json"), {
      mcpServers: { lusor: { url: "https://mcp.lusor.ai/mcp" } },
    });

    const clientOnly = runInitRemove({
      clients: ["cursor"],
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(clientOnly.ok).toBe(true);
    expect(clientOnly.removed).toEqual(["cursor"]);
    expect(clientOnly.results).toHaveLength(1);
    expect(clientOnly.results[0]?.client).toBe("cursor");
    expect(JSON.parse(readFileSync(join(home, ".cursor", "mcp.json"), "utf8"))).toEqual({
      mcpServers: {},
    });

    mkdirSync(join(home, ".codex"), { recursive: true });
    writeFileSync(join(home, ".codex", "config.toml"), ['[mcp_servers.lusor]', 'url = "https://mcp.lusor.ai/mcp"', ""].join("\n"));
    mkdirSync(join(home, ".pi", "agent"), { recursive: true });
    writeJson(join(home, ".pi", "agent", "mcp.json"), {
      mcpServers: { lusor: { url: "https://mcp.lusor.ai/mcp" } },
    });
    writeJson(join(home, ".claude.json"), {
      mcpServers: { lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" } },
    });

    const allReport = runInitRemove({ all: true, homeDir: home, cwd, env: { PATH: "" } });
    expect(allReport.ok).toBe(true);
    expect(allReport.removed).toEqual(["claude-code", "codex", "pi"]);
    expect(allReport.results.map((r) => r.client)).toEqual(["claude-code", "cursor", "codex", "pi"]);
    expect(allReport.results.find((r) => r.client === "cursor")?.status).toBe("not_configured");
  });

  test("refuses --remove combined with --auth with exit code 2", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    writeJson(join(home, ".claude.json"), {
      mcpServers: { lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" } },
    });

    let captured = "";
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      captured += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    }) as typeof process.stdout.write;
    try {
      expect(
        runInitCommand(["--remove", "--auth", "oauth", "--client", "claude-code"], {
          homeDir: home,
          cwd,
          env: { PATH: "" },
        }),
      ).toBe(2);
      const parsed = JSON.parse(captured);
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("invalid_arguments");
      expect(parsed.error).toContain("--auth");
    } finally {
      process.stdout.write = origWrite;
    }

    expect(JSON.parse(readFileSync(join(home, ".claude.json"), "utf8")).mcpServers.lusor).toEqual({
      type: "http",
      url: "https://mcp.lusor.ai/mcp",
    });
  });

  test("reports error and exit code 1 for symlinked or malformed config files without mutating them", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const dotfilesDir = makeTempDir();
    const jsonFixture = "malformed-json-remove-fixture";
    const tomlFixture = "malformed-toml-remove-fixture";

    const realClaude = join(dotfilesDir, "claude.json");
    writeFileSync(realClaude, JSON.stringify({ mcpServers: { lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" } } }));
    symlinkSync(realClaude, join(home, ".claude.json"));

    mkdirSync(join(home, ".codex"), { recursive: true });
    const badToml = `[mcp_servers.lusor\nvalue = "${tomlFixture}"\nurl = `;
    writeFileSync(join(home, ".codex", "config.toml"), badToml);

    mkdirSync(join(home, ".cursor"), { recursive: true });
    const badJson = `{ "token": "${jsonFixture}" `;
    writeFileSync(join(home, ".cursor", "mcp.json"), badJson);

    mkdirSync(join(home, ".pi", "agent"), { recursive: true });
    writeFileSync(join(home, ".pi", "agent", "mcp.json"), `{ "mcpServers": ${jsonFixture} `);

    let captured = "";
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      captured += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    }) as typeof process.stdout.write;
    try {
      expect(
        runInitCommand(["--remove", "--all"], {
          homeDir: home,
          cwd,
          env: { PATH: "" },
        }),
      ).toBe(1);
    } finally {
      process.stdout.write = origWrite;
    }

    const parsed = JSON.parse(captured);
    expect(parsed.ok).toBe(false);
    expect(parsed.action).toBe("remove");
    expect(parsed.results.map((r: { status: string }) => r.status)).toEqual(["error", "error", "error", "error"]);
    expect(parsed.results[0]?.error).toBe("Refusing to overwrite symbolic link; edit the target file directly");
    expect(parsed.results[1]?.error).toBe("Malformed JSON config; file left unchanged");
    expect(parsed.results[2]?.error).toBe("Malformed TOML config; file left unchanged");
    expect(parsed.results[3]?.error).toBe("Malformed JSON config; file left unchanged");
    expect(JSON.stringify(parsed)).not.toContain(jsonFixture);
    expect(JSON.stringify(parsed)).not.toContain(tomlFixture);

    expect(lstatSync(join(home, ".claude.json")).isSymbolicLink()).toBe(true);
    expect(JSON.parse(readFileSync(realClaude, "utf8")).mcpServers.lusor).toEqual({
      type: "http",
      url: "https://mcp.lusor.ai/mcp",
    });
    expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(badToml);
    expect(readFileSync(join(home, ".cursor", "mcp.json"), "utf8")).toBe(badJson);
  });

  test("refuses non-patchable Codex inline or dotted lusor entries without mutating the file", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    mkdirSync(join(home, ".codex"), { recursive: true });

    const inlineToml = [
      "# Important user comment",
      'mcp_servers.lusor = { url = "https://mcp.lusor.ai/mcp", enabled = true }',
      "",
    ].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), inlineToml);

    const inlineResult = runInitRemove({
      clients: ["codex"],
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(inlineResult.ok).toBe(false);
    expect(inlineResult.results[0]?.status).toBe("error");
    expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(inlineToml);

    const dottedToml = [
      "# Keep dotted comment",
      'mcp_servers.lusor.url = "https://mcp.lusor.ai/mcp"',
      "",
    ].join("\n");
    writeFileSync(join(home, ".codex", "config.toml"), dottedToml);

    const dottedResult = runInitRemove({
      clients: ["codex"],
      homeDir: home,
      cwd,
      env: { PATH: "" },
    });
    expect(dottedResult.ok).toBe(false);
    expect(dottedResult.results[0]?.status).toBe("error");
    expect(readFileSync(join(home, ".codex", "config.toml"), "utf8")).toBe(dottedToml);
  });

  test("does not require LUSOR_MCP_URL when removing", () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    writeJson(join(home, ".claude.json"), {
      mcpServers: { lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" } },
    });

    const report = runInitRemove({
      clients: ["claude-code"],
      homeDir: home,
      cwd,
      env: { PATH: "", LUSOR_MCP_URL: "http://mcp.insecure.example/mcp" },
    });
    expect(report.ok).toBe(true);
    expect(report.removed).toEqual(["claude-code"]);
    expect(JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"))).toEqual({
      mcpServers: {},
    });
  });
});
