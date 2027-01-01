import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DoctorRefusal, runDoctor, runDoctorCommand, type ExecFn } from "../src/doctor.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "lusor-doctor-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function mockFetch(routes: Record<string, { status: number; body?: unknown; error?: Error }>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const match = routes[url];
    if (!match) {
      throw new Error(`unexpected fetch to ${url}`);
    }
    if (match.error) throw match.error;
    return new Response(match.body !== undefined ? JSON.stringify(match.body) : "", {
      status: match.status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
}

function makeExec(overrides: Partial<Record<string, Awaited<ReturnType<ExecFn>>>>): ExecFn {
  return async (file) => {
    const hit = overrides[file];
    if (hit) return hit;
    return { ok: false, stdout: "", stderr: "not found", code: null, notFound: true };
  };
}

describe("runDoctor", () => {
  test("reports local readiness with ADB Wi-Fi/USB/emulator devices, WDA, ffmpeg, and model key without leaking secrets", async () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const fakeDeepseekKey = "sk-deepseek-super-secret-value-999";
    const fakeOpenAiKey = "sk-openai-super-secret-value-888";

    const report = await runDoctor({
      homeDir: home,
      cwd,
      platform: "darwin",
      nodeVersion: "22.19.0",
      env: {
        DEEPSEEK_API_KEY: fakeDeepseekKey,
        OPENAI_API_KEY: fakeOpenAiKey,
      },
      whichImpl: (bin) => (bin === "iproxy" ? "/opt/homebrew/bin/iproxy" : undefined),
      execImpl: makeExec({
        adb: {
          ok: true,
          code: 0,
          stderr: "",
          stdout: [
            "List of devices attached",
            "192.168.1.42:5555      device product:husky model:Pixel_8_Pro device:husky",
            "emulator-5554          device product:sdk_gphone64_arm64 model:sdk_gphone64",
            "R3CN123456A            unauthorized usb:1-1",
          ].join("\n"),
        },
        ffmpeg: {
          ok: true,
          code: 0,
          stderr: "",
          stdout: "ffmpeg version 7.1 Copyright (c) 2000-2024 the FFmpeg developers\n",
        },
      }),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": {
          status: 200,
          body: {
            value: {
              ready: true,
              ios: { model: "iPhone 15 Pro", udid: "00008130-ABC" },
              os: { version: "18.2" },
            },
          },
        },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": {
          status: 200,
          body: { resource: "https://mcp.lusor.ai/mcp" },
        },
      }),
    });

    expect(report.ok).toBe(true);
    expect(report.ready.local).toBe(true);
    expect(report.ready.cloud).toBe(false);
    expect(report.ready.mcp).toBe(false);
    expect(report.ready.mcpConfigured).toBe(false);

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(fakeDeepseekKey);
    expect(serialized).not.toContain(fakeOpenAiKey);
    expect(serialized.toLowerCase()).not.toContain("usb only");

    const adbCheck = report.checks.find((c) => c.id === "adb");
    expect(adbCheck?.status).toBe("ok");
    expect(adbCheck?.meta?.authorizedCount).toBe(2);
    expect(adbCheck?.meta?.totalCount).toBe(3);
    expect(adbCheck?.meta?.devices).toEqual([
      { serial: "192.168.1.42:5555", state: "device", connection: "wifi", model: "Pixel_8_Pro" },
      { serial: "emulator-5554", state: "device", connection: "emulator", model: "sdk_gphone64" },
      { serial: "R3CN123456A", state: "unauthorized", connection: "usb" },
    ]);

    const wdaCheck = report.checks.find((c) => c.id === "ios_wda");
    expect(wdaCheck?.status).toBe("ok");
    expect(wdaCheck?.meta?.iproxyAvailable).toBe(true);
    expect(wdaCheck?.meta?.model).toBe("iPhone 15 Pro");
    expect(wdaCheck?.meta?.iosVersion).toBe("18.2");

    const ffmpegCheck = report.checks.find((c) => c.id === "ffmpeg");
    expect(ffmpegCheck?.status).toBe("ok");
    expect(ffmpegCheck?.meta?.version).toBe("7.1");

    const modelCheck = report.checks.find((c) => c.id === "model_key");
    expect(modelCheck?.status).toBe("ok");
    expect(modelCheck?.meta?.model).toBe("deepseek/deepseek-flash");
    expect(modelCheck?.meta?.videoReaderReady).toBe(true);
    expect(modelCheck?.meta?.videoTranscriberReady).toBe(true);
  });

  test("fails runtime check on Node older than 22.19.0", async () => {
    const home = makeTempDir();
    const cwd = makeTempDir();

    const report = await runDoctor({
      homeDir: home,
      cwd,
      platform: "linux",
      nodeVersion: "20.18.0",
      env: { DEEPSEEK_API_KEY: "sk-test" },
      whichImpl: () => undefined,
      execImpl: makeExec({
        adb: { ok: true, code: 0, stdout: "List of devices attached\nemulator-5554\tdevice\n", stderr: "" },
      }),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    const runtimeCheck = report.checks.find((c) => c.id === "runtime");
    expect(runtimeCheck?.status).toBe("fail");
    expect(report.ready.local).toBe(false);
    expect(report.ok).toBe(false);
  });

  test("checks Cloud API readiness (200 ok, 401 fail, 500 warn, unset warn/fail) without leaking LUSOR_API_KEY", async () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const secretCloudKey = "lusor_secret_cloud_key_xyz";

    const okReport = await runDoctor({
      homeDir: home,
      cwd,
      cloud: true,
      nodeVersion: "22.20.0",
      env: { LUSOR_API_KEY: secretCloudKey, LUSOR_API_URL: "https://api.example.test" },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://api.example.test/v1/devices": {
          status: 200,
          body: { devices: [{ id: "dev-1" }, { id: "dev-2" }] },
        },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    expect(okReport.ok).toBe(true);
    expect(okReport.ready.cloud).toBe(true);
    expect(JSON.stringify(okReport)).not.toContain(secretCloudKey);
    const cloudOk = okReport.checks.find((c) => c.id === "cloud_api");
    expect(cloudOk?.status).toBe("ok");
    expect(cloudOk?.meta?.deviceCount).toBe(2);

    const rejectedReport = await runDoctor({
      homeDir: home,
      cwd,
      cloud: true,
      nodeVersion: "22.20.0",
      env: { LUSOR_API_KEY: secretCloudKey },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://api.lusor.ai/v1/devices": { status: 401, body: { error: "unauthorized" } },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    expect(rejectedReport.ok).toBe(false);
    expect(rejectedReport.ready.cloud).toBe(false);
    expect(rejectedReport.checks.find((c) => c.id === "cloud_api")?.status).toBe("fail");
    expect(JSON.stringify(rejectedReport)).not.toContain(secretCloudKey);

    const serverErrReport = await runDoctor({
      homeDir: home,
      cwd,
      cloud: true,
      nodeVersion: "22.20.0",
      env: { LUSOR_API_KEY: secretCloudKey },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://api.lusor.ai/v1/devices": { status: 503, body: { error: "unavailable" } },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    expect(serverErrReport.ok).toBe(false);
    expect(serverErrReport.checks.find((c) => c.id === "cloud_api")?.status).toBe("warn");
  });

  test("inspects local AI client configs read-only without emitting literal tokens and reports MCP readiness", async () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const literalToken = "lusor_literal_token_never_echo_me";

    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({
        mcpServers: {
          lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" },
        },
      }),
    );
    mkdirSync(join(home, ".cursor"), { recursive: true });
    writeFileSync(
      join(home, ".cursor", "mcp.json"),
      JSON.stringify({
        mcpServers: {
          lusor: {
            url: "https://mcp.lusor.ai/mcp",
            headers: { Authorization: `Bearer ${literalToken}` },
          },
        },
      }),
    );
    mkdirSync(join(home, ".codex"), { recursive: true });
    writeFileSync(
      join(home, ".codex", "config.toml"),
      '[mcp_servers.lusor]\nurl = "https://mcp.lusor.ai/mcp"\nbearer_token_env_var = "LUSOR_API_KEY"\n',
    );
    mkdirSync(join(home, ".pi", "agent"), { recursive: true });
    writeFileSync(join(home, ".pi", "agent", "mcp.json"), "{ malformed json");

    const report = await runDoctor({
      homeDir: home,
      cwd,
      nodeVersion: "22.20.0",
      env: { LUSOR_API_KEY: "lusor_env_secret_777" },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://api.lusor.ai/v1/devices": { status: 503, error: new Error("offline") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": {
          status: 200,
          body: { resource: "https://mcp.lusor.ai/mcp" },
        },
      }),
    });

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(literalToken);
    expect(serialized).not.toContain("lusor_env_secret_777");

    expect(report.ok).toBe(true);
    expect(report.ready.mcp).toBe(true);
    expect(report.ready.mcpConfigured).toBe(true);
    const mcpCheck = report.checks.find((c) => c.id === "mcp_auth");
    expect(mcpCheck?.status).toBe("ok");
    const configured = mcpCheck?.meta?.configuredClients as Array<{
      client: string;
      authMode: string;
      validEnvRef?: boolean;
      envVar?: string;
      envVarSet?: boolean;
    }>;
    expect(configured).toHaveLength(3);
    expect(configured.find((c) => c.client === "claude-code")?.authMode).toBe("oauth");
    expect(configured.find((c) => c.client === "cursor")?.authMode).toBe("api-key");
    expect(configured.find((c) => c.client === "cursor")?.validEnvRef).toBe(false);
    expect(configured.find((c) => c.client === "codex")?.envVar).toBe("LUSOR_API_KEY");
    expect(configured.find((c) => c.client === "codex")?.validEnvRef).toBe(true);
    expect(configured.find((c) => c.client === "codex")?.envVarSet).toBe(true);
    const malformed = mcpCheck?.meta?.malformedConfigs as Array<{ client: string; reason: string }>;
    expect(malformed).toHaveLength(1);
    expect(malformed[0]?.client).toBe("pi");
    expect(malformed[0]?.reason).toBe("Malformed JSON config");
  });

  test("ignores unrelated URLs named lusor and distinguishes OAuth configured vs API-key authenticated", async () => {
    const homeUnrelated = makeTempDir();
    const cwd = makeTempDir();
    writeFileSync(
      join(homeUnrelated, ".claude.json"),
      JSON.stringify({
        mcpServers: {
          lusor: { type: "http", url: "https://unrelated.example/mcp" },
          wrongPath: { type: "http", url: "https://mcp.lusor.ai/other" },
        },
      }),
    );

    const unrelatedReport = await runDoctor({
      homeDir: homeUnrelated,
      cwd,
      nodeVersion: "22.20.0",
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });
    expect(unrelatedReport.ok).toBe(false);
    expect(unrelatedReport.ready.mcp).toBe(false);
    expect(unrelatedReport.ready.mcpConfigured).toBe(false);
    const unrelatedMcp = unrelatedReport.checks.find((c) => c.id === "mcp_auth");
    expect(unrelatedMcp?.status).toBe("warn");
    expect(unrelatedMcp?.meta?.configuredClients).toEqual([]);

    const homeOauth = makeTempDir();
    writeFileSync(
      join(homeOauth, ".claude.json"),
      JSON.stringify({
        mcpServers: {
          lusor: { type: "http", url: "https://mcp.lusor.ai/mcp/" },
        },
      }),
    );

    const oauthReport = await runDoctor({
      homeDir: homeOauth,
      cwd,
      nodeVersion: "22.20.0",
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });
    expect(oauthReport.ok).toBe(false);
    expect(oauthReport.ready.mcpConfigured).toBe(true);
    expect(oauthReport.ready.mcp).toBe(false);
    const oauthMcp = oauthReport.checks.find((c) => c.id === "mcp_auth");
    expect(oauthMcp?.status).toBe("warn");
    expect(oauthMcp?.detail).toContain("sign-in is completed inside the client");

    const homeApiKey = makeTempDir();
    mkdirSync(join(homeApiKey, ".pi", "agent"), { recursive: true });
    writeFileSync(
      join(homeApiKey, ".pi", "agent", "mcp.json"),
      JSON.stringify({
        mcpServers: {
          lusor: {
            url: "https://mcp.lusor.ai/mcp",
            headers: { Authorization: "Bearer ${LUSOR_API_KEY}" },
          },
        },
      }),
    );

    const unsetApiKeyReport = await runDoctor({
      homeDir: homeApiKey,
      cwd,
      nodeVersion: "22.20.0",
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });
    expect(unsetApiKeyReport.ok).toBe(false);
    expect(unsetApiKeyReport.ready.mcpConfigured).toBe(true);
    expect(unsetApiKeyReport.ready.mcp).toBe(false);
    expect(unsetApiKeyReport.checks.find((c) => c.id === "mcp_auth")?.status).toBe("warn");

    const setApiKeyReport = await runDoctor({
      homeDir: homeApiKey,
      cwd,
      nodeVersion: "22.20.0",
      env: { LUSOR_API_KEY: "lusor_secret_for_mcp_test" },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://api.lusor.ai/v1/devices": { status: 503, error: new Error("offline") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });
    expect(setApiKeyReport.ok).toBe(true);
    expect(setApiKeyReport.ready.mcpConfigured).toBe(true);
    expect(setApiKeyReport.ready.mcp).toBe(true);
    expect(setApiKeyReport.checks.find((c) => c.id === "mcp_auth")?.status).toBe("ok");
    expect(JSON.stringify(setApiKeyReport)).not.toContain("lusor_secret_for_mcp_test");
  });

  test("never echoes untrusted Codex token refs, raw headers, or malformed parser excerpts", async () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const badBearerValue = "not-an-env-var-value";
    const identBearerValue = "pasted_ident_fixture_val";
    const badEnvHeaderValue = "Bearer pasted-header-fixture";
    const badJsonValue = "broken-json-fixture-val";
    const badTomlValue = "broken-toml-fixture-val";

    mkdirSync(join(home, ".codex"), { recursive: true });
    writeFileSync(
      join(home, ".codex", "config.toml"),
      [
        "[mcp_servers.lusor]",
        'url = "https://mcp.lusor.ai/mcp"',
        `bearer_token_env_var = "${badBearerValue}"`,
        "",
        "[mcp_servers.lusor_ident]",
        'url = "https://mcp.lusor.ai/mcp"',
        `bearer_token_env_var = "${identBearerValue}"`,
        "",
        "[mcp_servers.lusor_env_hdr]",
        'url = "https://mcp.lusor.ai/mcp"',
        `env_http_headers = { Authorization = "${badEnvHeaderValue}" }`,
        "",
      ].join("\n"),
    );

    writeFileSync(join(home, ".claude.json"), `{ "token": "${badJsonValue}" `);
    mkdirSync(join(cwd, ".codex"), { recursive: true });
    writeFileSync(join(cwd, ".codex", "config.toml"), `[mcp_servers.lusor\nvalue = "${badTomlValue}"`);

    const report = await runDoctor({
      homeDir: home,
      cwd,
      nodeVersion: "22.20.0",
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    const serialized = JSON.stringify(report);
    for (const fixture of [badBearerValue, identBearerValue, badEnvHeaderValue, badJsonValue, badTomlValue]) {
      expect(serialized).not.toContain(fixture);
    }

    const mcpCheck = report.checks.find((c) => c.id === "mcp_auth");
    expect(mcpCheck?.status).toBe("warn");
    expect(report.ready.mcp).toBe(false);

    const configured = mcpCheck?.meta?.configuredClients as Array<{
      serverName: string;
      authMode: string;
      validEnvRef?: boolean;
      envVar?: string;
      envVarSet?: boolean;
    }>;
    const badBearer = configured.find((c) => c.serverName === "lusor");
    expect(badBearer?.authMode).toBe("misconfigured");
    expect(badBearer?.validEnvRef).toBe(false);
    expect(badBearer?.envVar).toBeUndefined();
    expect(badBearer?.envVarSet).toBe(false);

    const identBearer = configured.find((c) => c.serverName === "lusor_ident");
    expect(identBearer?.validEnvRef).toBe(true);
    expect(identBearer?.envVar).toBeUndefined();
    expect(identBearer?.envVarSet).toBe(false);

    const badEnvHdr = configured.find((c) => c.serverName === "lusor_env_hdr");
    expect(badEnvHdr?.authMode).toBe("misconfigured");
    expect(badEnvHdr?.validEnvRef).toBe(false);
    expect(badEnvHdr?.envVar).toBeUndefined();
    expect(badEnvHdr?.envVarSet).toBe(false);
  });

  test("refuses plaintext non-loopback HTTP LUSOR_API_URL and LUSOR_MCP_URL without sending requests, while allowing loopback HTTP", async () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const fetchedUrls: string[] = [];
    const spyFetch = (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      fetchedUrls.push(url);
      if (url === "http://127.0.0.1:8100/status") throw new Error("ECONNREFUSED");
      if (url === "http://127.0.0.1:8787/v1/devices") {
        return new Response(JSON.stringify({ devices: [] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "http://[::1]:8788/.well-known/oauth-protected-resource") {
        return new Response(JSON.stringify({ resource: "http://[::1]:8788/mcp" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`unexpected fetch to ${url}`);
    }) as unknown as typeof fetch;

    const refusedReport = await runDoctor({
      homeDir: home,
      cwd,
      cloud: true,
      nodeVersion: "22.20.0",
      env: {
        LUSOR_API_KEY: "lusor_secret_never_send_over_http",
        LUSOR_API_URL: "http://api.insecure.example",
        LUSOR_MCP_URL: "http://mcp.insecure.example/mcp",
      },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: spyFetch,
    });

    expect(refusedReport.ok).toBe(false);
    expect(refusedReport.ready.cloud).toBe(false);
    expect(refusedReport.ready.mcp).toBe(false);
    expect(refusedReport.checks.find((c) => c.id === "cloud_api")?.status).toBe("fail");
    expect(refusedReport.checks.find((c) => c.id === "cloud_api")?.fix).toContain("https://");
    expect(refusedReport.checks.find((c) => c.id === "mcp_auth")?.status).toBe("fail");
    expect(refusedReport.checks.find((c) => c.id === "mcp_auth")?.fix).toContain("https://");
    expect(fetchedUrls.some((url) => url.includes("insecure.example"))).toBe(false);
    expect(JSON.stringify(refusedReport)).not.toContain("lusor_secret_never_send_over_http");

    fetchedUrls.length = 0;
    const loopbackReport = await runDoctor({
      homeDir: home,
      cwd,
      cloud: true,
      nodeVersion: "22.20.0",
      env: {
        LUSOR_API_KEY: "lusor_loopback_ok_key",
        LUSOR_API_URL: "http://127.0.0.1:8787",
        LUSOR_MCP_URL: "http://[::1]:8788/mcp",
      },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: spyFetch,
    });

    expect(loopbackReport.ok).toBe(true);
    expect(loopbackReport.ready.cloud).toBe(true);
    expect(loopbackReport.checks.find((c) => c.id === "cloud_api")?.status).toBe("ok");
    expect(loopbackReport.checks.find((c) => c.id === "mcp_auth")?.meta?.serverReachable).toBe(true);
    expect(fetchedUrls).toContain("http://127.0.0.1:8787/v1/devices");
    expect(fetchedUrls).toContain("http://[::1]:8788/.well-known/oauth-protected-resource");
  });

  test("resolves custom MOBILE_USE_CONFIG_PATH and rejects invalid --wda-url or --model", async () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const customConfig = join(cwd, "custom-config.toml");
    writeFileSync(customConfig, '[agent]\nmodel = "anthropic/claude-sonnet-4-6"\n');

    const report = await runDoctor({
      homeDir: home,
      cwd,
      nodeVersion: "22.20.0",
      env: { MOBILE_USE_CONFIG_PATH: customConfig, ANTHROPIC_API_KEY: "sk-ant-test-secret" },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 503, error: new Error("offline") },
      }),
    });

    const modelCheck = report.checks.find((c) => c.id === "model_key");
    expect(modelCheck?.status).toBe("ok");
    expect(modelCheck?.meta?.model).toBe("anthropic/claude-sonnet-4-6");
    expect(JSON.stringify(report)).not.toContain("sk-ant-test-secret");

    await expect(runDoctor({ homeDir: home, cwd, wdaUrl: "ftp://invalid" })).rejects.toBeInstanceOf(DoctorRefusal);
    await expect(runDoctor({ homeDir: home, cwd, model: "missing-slash" })).rejects.toBeInstanceOf(DoctorRefusal);
  });

  test("runDoctorCommand handles --help and invalid flags with proper exit codes", async () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    let captured = "";
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      captured += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    }) as typeof process.stdout.write;

    try {
      expect(await runDoctorCommand(["--help"])).toBe(0);
      expect(captured).toContain("lusor doctor:");
      expect(captured).toContain("--check-input");

      captured = "";
      expect(await runDoctorCommand(["--check-input=false"])).toBe(2);
      expect(JSON.parse(captured).error).toContain("--check-input takes no value");

      captured = "";
      expect(await runDoctorCommand(["--unknown-flag"], { homeDir: home, cwd })).toBe(2);
      expect(JSON.parse(captured)).toEqual({
        success: false,
        error: "unsupported_option: --unknown-flag is not an option of lusor doctor",
      });

      captured = "";
      expect(await runDoctorCommand(["extra-arg"], { homeDir: home, cwd })).toBe(2);
      expect(JSON.parse(captured).success).toBe(false);
    } finally {
      process.stdout.write = origWrite;
    }
  });
});

describe("doctor --check-input", () => {
  const denied = "java.lang.SecurityException: Injecting input events requires the INJECT_EVENTS permission.";

  async function diagnose(lines: string[], responses: Record<string, Awaited<ReturnType<ExecFn>>>, checkInput?: boolean) {
    const calls: string[][] = [];
    const report = await runDoctor({
      checkInput,
      homeDir: makeTempDir(),
      cwd: makeTempDir(),
      env: { DEEPSEEK_API_KEY: "sk-test" },
      whichImpl: () => undefined,
      fetchImpl: mockFetch({}),
      execImpl: async (file, args) => {
        if (file !== "adb") return { ok: false, code: null, stdout: "", stderr: "", notFound: true };
        calls.push([...args]);
        if (args[0] === "devices") {
          return { ok: true, code: 0, stdout: ["List of devices attached", ...lines].join("\n"), stderr: "" };
        }
        return responses[args[1]!]!;
      },
    });
    return { calls, report, adb: report.checks.find((check) => check.id === "adb")! };
  }

  test("keeps the default read-only and skips phones without authorization", async () => {
    const normal = await diagnose(["phone device"], {});
    expect(normal.calls).toEqual([["devices", "-l"]]);
    expect(normal.report.ready.local).toBe(true);
    const offline = await diagnose(["phone offline", "other unauthorized"], {}, true);
    expect(offline.calls).toEqual([["devices", "-l"]]);
    expect(offline.adb.fix).toContain("authorization prompt");
  });

  test("warns about refused input even when adb exits successfully", async () => {
    const { adb, report } = await diagnose(["phone device"], {
      phone: { ok: true, code: 0, stdout: denied, stderr: "" },
    }, true);
    expect(adb.status).toBe("warn");
    expect(adb.detail).toContain("phone blocks simulated input");
    expect(adb.fix).toContain("USB debugging (Security settings)");
    expect(report.ready.local).toBe(false);
    expect(report.ok).toBe(false);
    expect(report.summary).toContain("no Android device passed");
  });

  test("targets each authorized serial once and keeps a working phone usable", async () => {
    const { calls, adb, report } = await diagnose(["usb device", "other offline", "wifi:5555 device", "pending unauthorized"], {
      usb: { ok: false, code: 1, stdout: "", stderr: denied },
      "wifi:5555": { ok: true, code: 0, stdout: "", stderr: "" },
    }, true);
    expect(calls).toEqual([
      ["devices", "-l"],
      ["-s", "usb", "shell", "input", "keyevent", "0"],
      ["-s", "wifi:5555", "shell", "input", "keyevent", "0"],
    ]);
    expect(adb.status).toBe("warn");
    expect(adb.detail).toContain("usb blocks simulated input");
    expect(adb.detail).toContain("wifi:5555 accepted simulated input");
    expect(adb.meta?.devices).toEqual([
      { serial: "usb", state: "device", connection: "usb", input: "blocked" },
      { serial: "other", state: "offline", connection: "usb" },
      { serial: "wifi:5555", state: "device", connection: "wifi", input: "ok" },
      { serial: "pending", state: "unauthorized", connection: "usb" },
    ]);
    expect(report.ready.local).toBe(true);
  });

  test("does not diagnose a permission denial when the probe times out", async () => {
    const { adb, report } = await diagnose(["phone device"], {
      phone: { ok: false, code: null, stdout: "", stderr: "timeout" },
    }, true);
    expect(adb.status).toBe("warn");
    expect(adb.detail).toContain("could not verify simulated input on phone");
    expect(adb.fix).not.toContain("Xiaomi");
    expect(report.ready.local).toBe(false);
  });
});

describe("doctor WebDriverAgent diagnostics", () => {
  const url = "http://127.0.0.1:8100";
  async function diagnose(status: Response | Error, explicit = true) {
    const report = await runDoctor({
      homeDir: makeTempDir(),
      cwd: makeTempDir(),
      env: { DEEPSEEK_API_KEY: "sk-test" },
      wdaUrl: explicit ? url : undefined,
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: (async (input) => {
        if (String(input) !== `${url}/status`) throw new Error("offline");
        if (status instanceof Error) throw status;
        return status;
      }) as typeof fetch,
    });
    expect(report.ready.local).toBe(false);
    expect(JSON.stringify(report)).not.toContain("private-response");
    return report.checks.find((check) => check.id === "ios_wda")!;
  }

  test("reports a runner that answered but is not ready", async () => {
    const check = await diagnose(Response.json({ value: { ready: false, message: "private-response" } }));
    expect(check.status).toBe("fail");
    expect(check.meta?.reachable).toBe(true);
    expect(check.detail).toContain("not ready");
    expect(check.fix).toContain("runner");
  });

  test("distinguishes a wrong HTTP endpoint from a missing runner", async () => {
    const check = await diagnose(new Response("private-response", { status: 404 }), false);
    expect(check.status).toBe("warn");
    expect(check.meta?.reachable).toBe(true);
    expect(check.detail).toContain("HTTP 404");
    expect(check.fix).toContain("--wda-url");
  });

  test("identifies a non-WDA response without printing its contents", async () => {
    for (const reply of [new Response("private-response"), Response.json({ ready: true })]) {
      const check = await diagnose(reply);
      expect(check.detail).toContain("unexpected response");
      expect(check.meta?.reachable).toBe(true);
    }
  });

  test("retains USB forwarding advice when the endpoint is unreachable", async () => {
    const check = await diagnose(new Error("private-response"));
    expect(check.meta?.reachable).toBe(false);
    expect(check.fix).toContain("iproxy 8100 8100");
  });
});

describe("runDoctor when adb devices fails", () => {
  async function failedAdbCheck(stderr: string) {
    const report = await runDoctor({
      homeDir: makeTempDir(),
      cwd: makeTempDir(),
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({ adb: { ok: false, code: 1, stdout: "", stderr } }),
      fetchImpl: mockFetch({}),
    });
    return report.checks.find((c) => c.id === "adb");
  }
  const startFailure = (logLine: string) => [
    "* daemon not running; starting now at tcp:5037",
    "ADB server didn't ACK",
    "Full server startup log: /tmp/adb.1000.log",
    "Server had pid: 4242",
    "--- adb starting (pid 4242) ---",
    "12-28 12:21:18.563  4242  4242 I adb     : main.cpp:65 Android Debug Bridge version 1.0.41",
    logLine,
    "",
    "* failed to start daemon",
    "adb: failed to check server version: cannot connect to daemon",
    "",
  ].join("\n");

  test("names the taken port when the adb server cannot start", async () => {
    const check = await failedAdbCheck(startFailure(
      "12-28 12:21:19.064  4242  4242 F adb     : main.cpp:172 could not install *smartsocket* listener: Address already in use",
    ));
    expect(check?.status).toBe("warn");
    expect(check?.detail).toBe("adb devices -l failed: could not install *smartsocket* listener: Address already in use");
    expect(check?.fix).toBe("Another program is using the adb server's port (5037 by default). Stop that program, then re-run lusor doctor.");
  });

  test("skips adb's progress lines when the log names no cause", async () => {
    const check = await failedAdbCheck(startFailure("--- end of log ---"));
    expect(check?.detail).toBe("adb devices -l failed: ADB server didn't ACK");
    expect(check?.fix).toContain("adb start-server");
  });

  test("keeps the first line of any other failure", async () => {
    const check = await failedAdbCheck("adb: some other failure\nsecond line\n");
    expect(check?.detail).toBe("adb devices -l failed: adb: some other failure");
    expect(check?.fix).toContain("adb start-server");
  });

  test("still reports a failure that prints nothing", async () => {
    expect((await failedAdbCheck(""))?.detail).toBe("adb devices -l failed: unknown error");
  });
});

describe("runDoctor adb recovery", () => {
  async function adbCheck(lines: string[]) {
    const report = await runDoctor({
      homeDir: makeTempDir(),
      cwd: makeTempDir(),
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({
        adb: { ok: true, code: 0, stderr: "", stdout: ["List of devices attached", ...lines].join("\n") + "\n" },
      }),
      fetchImpl: mockFetch({}),
    });
    return report.checks.find((c) => c.id === "adb");
  }

  test("keeps the authorization prompt advice for an unauthorized phone", async () => {
    const check = await adbCheck(["R3CN123456A            unauthorized usb:1-1"]);
    expect(check?.status).toBe("warn");
    expect(check?.detail).toBe("1 Android device found, none authorized: R3CN123456A (unauthorized)");
    expect(check?.fix).toBe(
      "Accept the debugging authorization prompt on your Android phone (Wireless Debugging over Wi-Fi or USB debugging), then re-run lusor doctor.",
    );
  });

  test("tells an offline phone to reconnect instead of asking for the authorization prompt", async () => {
    const check = await adbCheck(["R3CN123456A            offline usb:1-1"]);
    expect(check?.status).toBe("warn");
    expect(check?.detail).toBe("1 Android device found, none authorized: R3CN123456A (offline)");
    expect(check?.fix).toContain("Reconnect the offline Android phone");
    expect(check?.fix).not.toContain("authorization prompt");
  });

  test("reads the two-word no permissions state and points to USB permissions", async () => {
    const check = await adbCheck([
      "R3CN123456A            no permissions (user in plugdev group; are your udev rules wrong?); see [http://developer.android.com/tools/device.html] usb:1-1",
    ]);
    expect(check?.detail).toBe("1 Android device found, none authorized: R3CN123456A (no permissions)");
    expect(check?.meta?.devices).toEqual([{ serial: "R3CN123456A", state: "no permissions", connection: "usb" }]);
    expect(check?.fix).toContain("udev rules");
    expect(check?.fix).not.toContain("authorization prompt");
  });

  test("gives one recovery step per state when offline and unauthorized phones are mixed", async () => {
    const check = await adbCheck(["R3CN123456A            offline usb:1-1", "ZY22BBBBBBB            unauthorized usb:1-2", "emulator-5554          offline"]);
    expect(check?.detail).toBe("3 Android devices found, none authorized: R3CN123456A (offline), ZY22BBBBBBB (unauthorized), emulator-5554 (offline)");
    expect(check?.fix).toContain("Reconnect the offline Android phone");
    expect(check?.fix).toContain("authorization prompt");
    expect(check?.fix?.match(/Reconnect the offline Android phone/g)?.length).toBe(1);
  });
});

describe("runDoctor malformed MCP config diagnostics", () => {
  test("surfaces malformed client configs in detail and fix without echoing contents", async () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const badSnippet = "secret-broken-json-fixture";
    const claudePath = join(home, ".claude.json");
    const codexPath = join(cwd, ".codex", "config.toml");

    writeFileSync(claudePath, `{ "token": "${badSnippet}"`);
    mkdirSync(join(cwd, ".codex"), { recursive: true });
    writeFileSync(codexPath, `[mcp_servers.lusor\nurl = "https://mcp.lusor.ai/mcp"`);

    const report = await runDoctor({
      homeDir: home,
      cwd,
      nodeVersion: "22.20.0",
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    expect(JSON.stringify(report)).not.toContain(badSnippet);
    const mcpCheck = report.checks.find((c) => c.id === "mcp_auth");
    expect(mcpCheck?.status).toBe("warn");
    expect(mcpCheck?.detail).toContain("2 client configs could not be read");
    expect(mcpCheck?.detail).toContain(`Claude Code (${claudePath}): Malformed JSON config`);
    expect(mcpCheck?.detail).toContain(`Codex (${codexPath}): Malformed TOML config`);
    expect(mcpCheck?.fix).toContain("Check, repair, or remove the client config files");
    expect(mcpCheck?.fix).toContain(claudePath);
    expect(mcpCheck?.fix).toContain(codexPath);
    expect(mcpCheck?.fix).toContain("re-run lusor doctor");
  });

  test("keeps mcp_auth ok when one client is authenticated while surfacing another client's malformed config", async () => {
    const home = makeTempDir();
    const cwd = makeTempDir();
    const piPath = join(home, ".pi", "agent", "mcp.json");

    mkdirSync(join(home, ".codex"), { recursive: true });
    writeFileSync(
      join(home, ".codex", "config.toml"),
      '[mcp_servers.lusor]\nurl = "https://mcp.lusor.ai/mcp"\nbearer_token_env_var = "LUSOR_API_KEY"\n',
    );
    mkdirSync(join(home, ".pi", "agent"), { recursive: true });
    writeFileSync(piPath, "{ not valid json");

    const report = await runDoctor({
      homeDir: home,
      cwd,
      nodeVersion: "22.20.0",
      env: { LUSOR_API_KEY: "lusor_env_secret_malformed_test" },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://api.lusor.ai/v1/devices": { status: 503, error: new Error("offline") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    const mcpCheck = report.checks.find((c) => c.id === "mcp_auth");
    expect(mcpCheck?.status).toBe("ok");
    expect(report.ready.mcp).toBe(true);
    expect(mcpCheck?.detail).toContain("1 client config could not be read");
    expect(mcpCheck?.detail).toContain(`Pi (${piPath}): Malformed JSON config`);
    expect(mcpCheck?.fix).toContain(`Check, repair, or remove the client config file (${piPath})`);
    expect(JSON.stringify(report)).not.toContain("lusor_env_secret_malformed_test");
  });
});

describe("runDoctor video reader diagnostics", () => {
  test("surfaces partial video reader config in detail and fix even when model key is ok", async () => {
    const report = await runDoctor({
      homeDir: makeTempDir(),
      cwd: makeTempDir(),
      nodeVersion: "22.20.0",
      env: {
        DEEPSEEK_API_KEY: "sk-deepseek-test-secret",
        LUSOR_VIDEO_READER_BASE_URL: "https://video.example.test/v1",
      },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({}),
    });

    const modelCheck = report.checks.find((c) => c.id === "model_key");
    expect(modelCheck?.status).toBe("ok");
    expect(modelCheck?.meta?.videoReaderReady).toBe(false);
    expect(modelCheck?.detail).toContain("Video reader config is incomplete (missing LUSOR_VIDEO_READER_API_KEY and LUSOR_VIDEO_READER_MODEL)");
    expect(modelCheck?.fix).toContain("LUSOR_VIDEO_READER_API_KEY and LUSOR_VIDEO_READER_MODEL");
    expect(modelCheck?.fix).toContain("LUSOR_VIDEO_READER_*");
    expect(JSON.stringify(report)).not.toContain("sk-deepseek-test-secret");
  });

  test("appends video reader recovery advice when main model key is unset", async () => {
    const report = await runDoctor({
      homeDir: makeTempDir(),
      cwd: makeTempDir(),
      nodeVersion: "22.20.0",
      env: {
        LUSOR_VIDEO_READER_BASE_URL: "https://video.example.test/v1",
        LUSOR_VIDEO_READER_API_KEY: "sk-video-secret-never-echo",
      },
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({}),
    });

    const modelCheck = report.checks.find((c) => c.id === "model_key");
    expect(modelCheck?.status).toBe("warn");
    expect(modelCheck?.detail).toContain("DEEPSEEK_API_KEY is unset");
    expect(modelCheck?.detail).toContain("Video reader config is incomplete (missing LUSOR_VIDEO_READER_MODEL)");
    expect(modelCheck?.fix).toContain("Export DEEPSEEK_API_KEY");
    expect(modelCheck?.fix).toContain("LUSOR_VIDEO_READER_MODEL");
    expect(JSON.stringify(report)).not.toContain("sk-video-secret-never-echo");
  });
});

describe("runDoctor summary local readiness", () => {
  test("names only the missing model key when a phone is already ready", async () => {
    const report = await runDoctor({
      homeDir: makeTempDir(),
      cwd: makeTempDir(),
      nodeVersion: "22.20.0",
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({
        adb: {
          ok: true,
          code: 0,
          stderr: "",
          stdout: "List of devices attached\n192.168.1.12:34585\tdevice model:SM_M325F\n",
        },
      }),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    expect(report.ready.local).toBe(false);
    expect(report.summary).toBe(
      "Not ready: set a model key for local runs, set LUSOR_API_KEY for --cloud, or run lusor init for MCP.",
    );
  });

  test("names only the missing phone when a model key is already set", async () => {
    const report = await runDoctor({
      homeDir: makeTempDir(),
      cwd: makeTempDir(),
      nodeVersion: "22.20.0",
      env: { DEEPSEEK_API_KEY: "sk-test-summary" },
      whichImpl: () => undefined,
      execImpl: makeExec({
        adb: { ok: true, code: 0, stderr: "", stdout: "List of devices attached\n" },
      }),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    expect(report.ready.local).toBe(false);
    expect(report.summary).toBe(
      "Not ready: connect an Android or iPhone device for local runs, set LUSOR_API_KEY for --cloud, or run lusor init for MCP.",
    );
  });

  test("keeps both steps when neither phone nor model key is ready", async () => {
    const report = await runDoctor({
      homeDir: makeTempDir(),
      cwd: makeTempDir(),
      nodeVersion: "22.20.0",
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({
        adb: { ok: true, code: 0, stderr: "", stdout: "List of devices attached\n" },
      }),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    expect(report.summary).toBe(
      "Not ready: connect an Android or iPhone device and set a model key for local runs, set LUSOR_API_KEY for --cloud, or run lusor init for MCP.",
    );
  });

  test("names only the missing model key when MCP is configured and a phone is ready", async () => {
    const home = makeTempDir();
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" } } }),
    );
    const report = await runDoctor({
      homeDir: home,
      cwd: makeTempDir(),
      nodeVersion: "22.20.0",
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({
        adb: {
          ok: true,
          code: 0,
          stderr: "",
          stdout: "List of devices attached\n192.168.1.12:34585\tdevice model:SM_M325F\n",
        },
      }),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });

    expect(report.ready.mcpConfigured).toBe(true);
    expect(report.summary).toBe(
      "Not ready: MCP is configured, but sign-in is completed inside your AI client (or export LUSOR_API_KEY for API-key auth); for local runs set a model key.",
    );
  });
});

describe("runDoctor with a server added by claude mcp add", () => {
  // `claude mcp add` without --scope writes ~/.claude.json like this (captured from Claude Code 2.1.354).
  const added = { lusor: { type: "http", url: "https://mcp.lusor.ai/mcp" } };

  async function inspect(cwd: string, projects: Record<string, unknown>) {
    const home = makeTempDir();
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ projects }));
    const report = await runDoctor({
      homeDir: home,
      cwd,
      nodeVersion: "22.20.0",
      env: {},
      whichImpl: () => undefined,
      execImpl: makeExec({}),
      fetchImpl: mockFetch({
        "http://127.0.0.1:8100/status": { status: 503, error: new Error("ECONNREFUSED") },
        "https://mcp.lusor.ai/.well-known/oauth-protected-resource": { status: 200, body: {} },
      }),
    });
    const check = report.checks.find((c) => c.id === "mcp_auth");
    return { report, check, configured: check?.meta?.configuredClients as Array<Record<string, unknown>> };
  }

  function makeDir(...path: string[]): string {
    const dir = join(...path);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  test("finds it from the project's directory and does not suggest lusor init", async () => {
    const project = realpathSync(makeTempDir());
    const { report, check, configured } = await inspect(project, { [project]: { mcpServers: added } });

    expect(report.ready.mcpConfigured).toBe(true);
    expect(configured).toHaveLength(1);
    expect(configured[0]).toMatchObject({ client: "claude-code", scope: "local", serverName: "lusor", authMode: "oauth" });
    expect(check?.detail).toContain("configured for OAuth in Claude Code");
    expect(check?.fix).toContain("Finish OAuth sign-in");
  });

  test("finds it from a subdirectory, a symlink and a linked worktree of the repository", async () => {
    const base = realpathSync(makeTempDir());
    const repo = makeDir(base, "repo");
    const gitDir = makeDir(repo, ".git", "worktrees", "feature");
    writeFileSync(join(gitDir, "commondir"), "../..\n");
    const worktree = makeDir(base, "feature");
    writeFileSync(join(worktree, ".git"), `gitdir: ${gitDir}\n`);

    const link = join(base, "link");
    symlinkSync(repo, link);

    for (const cwd of [makeDir(repo, "src", "deep"), link, worktree, makeDir(worktree, "src")]) {
      const { configured } = await inspect(cwd, { [repo]: { mcpServers: added } });
      expect(configured.map((entry) => entry.scope)).toEqual(["local"]);
    }
  });

  test("leaves out servers of other projects, as Claude Code does", async () => {
    const base = realpathSync(makeTempDir());
    const repo = makeDir(base, "repo");
    makeDir(repo, ".git", "modules", "lib");
    const submodule = makeDir(repo, "lib");
    writeFileSync(join(submodule, ".git"), "gitdir: ../.git/modules/lib\n");
    const plainChild = makeDir(base, "plain", "child");

    for (const [cwd, other] of [[submodule, repo], [plainChild, join(base, "plain")], [repo, base]] as const) {
      const { report, configured } = await inspect(cwd, { [other]: { mcpServers: added } });
      expect(configured).toEqual([]);
      expect(report.ready.mcpConfigured).toBe(false);
    }
  });

  test("never echoes a literal key saved by --header", async () => {
    const project = realpathSync(makeTempDir());
    const literalToken = "lusor_literal_token_never_echo_me";
    const { report, configured } = await inspect(project, {
      [project]: { mcpServers: { lusor: { ...added.lusor, headers: { Authorization: `Bearer ${literalToken}` } } } },
    });
    expect(configured[0]).toMatchObject({ scope: "local", authMode: "api-key", validEnvRef: false });
    expect(JSON.stringify(report)).not.toContain(literalToken);
  });
});
