import { afterEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import {
  extractTarGzSafely,
  normalizeSkillLang,
  resolveSkillsTargetDir,
  runSkillsCommand,
  sanitizeUrlForDisplay,
  SKILL_LANG_ENV,
  SkillsRefusal,
  validateSkillsSourceUrl,
  withSkillLang,
} from "../src/skills.js";

const CLI_DIR = resolve(import.meta.dir, "..");
const FAKE_LOCAL_ID = `local-${randomUUID()}`;

const tempDirs: string[] = [];

function makeTempDir(prefix = "lusor-skills-test-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

async function runCli(
  argv: string[],
  options: { env?: Record<string, string | undefined>; cwd?: string } = {},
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
  const proc = Bun.spawn(["bun", "run", join(CLI_DIR, "src/cli.ts"), ...argv], {
    cwd: options.cwd ?? CLI_DIR,
    env,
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

function writeFile(filePath: string, content: string, mode?: number): void {
  mkdirSync(resolve(filePath, ".."), { recursive: true });
  writeFileSync(filePath, content, "utf8");
  if (mode !== undefined) {
    chmodSync(filePath, mode);
  }
}

function createCatalogFixture(): string {
  const root = makeTempDir("lusor-skills-catalog-");

  writeFile(
    join(root, "skills/core/phone-setup/SKILL.md"),
    `---
name: phone-setup
description: Connect your iPhone or Android phone to Lusor.
---

# Phone setup

English instructions.
`,
  );
  writeFile(
    join(root, "skills/core/phone-setup/SKILL.ko.md"),
    `---
name: phone-setup
description: iPhone 또는 Android 폰을 Lusor에 연결합니다.
---

# 폰 설정

한국어 안내입니다.
`,
  );

  writeFile(
    join(root, "skills/apps/airbnb/SKILL.md"),
    `---
name: airbnb
description: Search stays in Airbnb.
platform: [android, ios]
app_package: com.airbnb.android
---

# Airbnb

See [references/guide.md](references/guide.md) and [references/en-only.md](references/en-only.md).
`,
  );
  writeFile(
    join(root, "skills/apps/airbnb/SKILL.ko.md"),
    `---
name: airbnb
description: Airbnb에서 숙소를 검색합니다.
platform: [android, ios]
app_package: com.airbnb.android
---

# Airbnb

[references/guide.ko.md](references/guide.ko.md)를 참고하세요.
`,
  );
  writeFile(join(root, "skills/apps/airbnb/references/guide.md"), "# English guide\n");
  writeFile(join(root, "skills/apps/airbnb/references/guide.ko.md"), "# 한국어 가이드\n");
  writeFile(join(root, "skills/apps/airbnb/references/en-only.md"), "# English fallback reference\n");
  writeFile(
    join(root, "skills/apps/airbnb/verification.json"),
    JSON.stringify({ runs: [{ date: "2026-12-20", result: "pass" }] }, null, 2) + "\n",
  );
  writeFile(join(root, "skills/apps/airbnb/scripts/helper.sh"), "#!/usr/bin/env bash\necho ok\n", 0o755);

  writeFile(
    join(root, "skills/apps/weather/SKILL.md"),
    `---
name: weather
description: Check local forecasts.
platform: [android]
---

# Weather

English only skill.
`,
  );

  writeFile(
    join(root, "skills/kits/mobile-qa/SKILL.md"),
    `---
name: mobile-qa
description: Run checkout smoke check.
platform: [android, ios]
capabilities: [read, act]
---

# Mobile QA

English kit docs.
`,
  );
  writeFile(
    join(root, "skills/kits/mobile-qa/SKILL.ko.md"),
    `---
name: mobile-qa
description: 결제 QA 스모크 테스트를 실행합니다.
platform: [android, ios]
capabilities: [read, act]
---

# 모바일 QA

한국어 Kit 문서.
`,
  );
  writeFile(join(root, "skills/kits/mobile-qa/run.ts"), "export const ok = true;\n");
  writeFile(join(root, "skills/kits/mobile-qa/output.schema.json"), '{"type":"object"}\n');
  writeFile(join(root, "skills/kits/mobile-qa/sample-output.json"), '{"status":"ok"}\n');

  return root;
}

function createRepoLayoutFixture(): string {
  const root = makeTempDir("lusor-skills-repo-");
  writeFile(
    join(root, "plugins/lusor/skills/lusor/SKILL.md"),
    "---\nname: lusor\ndescription: Core Lusor skill.\n---\n# Lusor\n",
  );
  writeFile(
    join(root, "skills/settings/SKILL.md"),
    "---\nname: settings\ndescription: Open Settings.\nplatform: [android]\n---\n# Settings\n",
  );
  writeFile(
    join(root, "kits/price-check/SKILL.md"),
    "---\nname: price-check\ndescription: Compare prices.\nplatform: [android]\ncapabilities: [read]\n---\n# Price check\n",
  );
  writeFile(join(root, "kits/price-check/run.ts"), "console.log('run');\n");
  return root;
}

function createFlatLayoutFixture(): string {
  const root = makeTempDir("lusor-skills-flat-");
  writeFile(
    join(root, "calendar/SKILL.md"),
    "---\nname: calendar\ndescription: Manage events.\nplatform: [ios]\n---\n# Calendar\n",
  );
  return root;
}

interface RawTarItem {
  name: string;
  typeflag?: string;
  mode?: number;
  content?: string;
}

function buildTarGz(items: readonly RawTarItem[]): Uint8Array<ArrayBuffer> {
  const blocks: Uint8Array[] = [];
  for (const item of items) {
    const header = new Uint8Array(512);
    const contentBytes = Buffer.from(item.content ?? "", "utf8");
    const typeflag = item.typeflag ?? "0";
    const mode = item.mode ?? (typeflag === "5" ? 0o755 : 0o644);
    const size = typeflag === "0" ? contentBytes.length : 0;

    Buffer.from(item.name, "utf8").copy(header, 0, 0, 100);
    Buffer.from(`${mode.toString(8).padStart(7, "0")}\0`, "ascii").copy(header, 100);
    Buffer.from("0000000\0", "ascii").copy(header, 108);
    Buffer.from("0000000\0", "ascii").copy(header, 116);
    Buffer.from(`${size.toString(8).padStart(11, "0")}\0`, "ascii").copy(header, 124);
    Buffer.from("00000000000\0", "ascii").copy(header, 136);
    header.fill(0x20, 148, 156);
    header[156] = typeflag.charCodeAt(0);
    Buffer.from("ustar\0", "ascii").copy(header, 257);
    Buffer.from("00", "ascii").copy(header, 263);

    let checksum = 0;
    for (let i = 0; i < 512; i += 1) checksum += header[i] ?? 0;
    Buffer.from(`${checksum.toString(8).padStart(6, "0")}\0 `, "ascii").copy(header, 148);

    blocks.push(header);
    if (size > 0) {
      const paddedLen = Math.ceil(size / 512) * 512;
      const body = new Uint8Array(paddedLen);
      contentBytes.copy(body, 0);
      blocks.push(body);
    }
  }
  blocks.push(new Uint8Array(1024));
  const gz = gzipSync(Buffer.concat(blocks));
  const copy = new Uint8Array(new ArrayBuffer(gz.byteLength));
  copy.set(gz);
  return copy;
}

describe("lusor --lang flag and env restoration", () => {
  test("normalizeSkillLang normalizes en/en-* and ko/ko-* and rejects invalid values", () => {
    expect(normalizeSkillLang("en")).toBe("en");
    expect(normalizeSkillLang("EN")).toBe("en");
    expect(normalizeSkillLang("en-US")).toBe("en");
    expect(normalizeSkillLang("ko")).toBe("ko");
    expect(normalizeSkillLang("KO")).toBe("ko");
    expect(normalizeSkillLang("ko-KR")).toBe("ko");
    expect(normalizeSkillLang("ko-kr")).toBe("ko");

    expect(normalizeSkillLang("")).toBeUndefined();
    expect(normalizeSkillLang("fr")).toBeUndefined();
    expect(normalizeSkillLang("en-")).toBeUndefined();
    expect(normalizeSkillLang("korean")).toBeUndefined();
  });

  test("withSkillLang sets LUSOR_SKILL_LANG only inside scope and restores prior value", async () => {
    const fakeEnv: NodeJS.ProcessEnv = {};
    const seenUnset = await withSkillLang(
      "ko",
      async () => fakeEnv[SKILL_LANG_ENV],
      fakeEnv,
    );
    expect(seenUnset).toBe("ko");
    expect(Object.hasOwn(fakeEnv, SKILL_LANG_ENV)).toBe(false);

    fakeEnv[SKILL_LANG_ENV] = "en";
    let caught = false;
    try {
      await withSkillLang(
        "ko",
        async () => {
          expect(fakeEnv[SKILL_LANG_ENV]).toBe("ko");
          throw new Error("boom");
        },
        fakeEnv,
      );
    } catch {
      caught = true;
    }
    expect(caught).toBe(true);
    expect(fakeEnv[SKILL_LANG_ENV]).toBe("en");
  });

  test("CLI --help documents --lang and skills with no dashes or USB-only copy", async () => {
    const res = await runCli(["--help"]);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain("--lang <en|ko>");
    expect(res.stdout).toContain("lusor skills <list|install|validate>");
    expect(res.stdout).not.toContain("\u2014");
    expect(res.stdout).not.toContain("\u2013");
    expect(res.stdout.toLowerCase()).not.toContain("usb only");
  });

  test("CLI refuses invalid --lang values, --lang with --cloud, and unsupported commands", async () => {
    const cases: Array<{ argv: string[]; expected: string }> = [
      { argv: ["run", "Open Settings", "--lang", "fr"], expected: "bad_request:" },
      { argv: ["run", "Open Settings", "--lang"], expected: "bad_request:" },
      { argv: ["run", "Open Settings", "--lang", "ko", "--lang", "en"], expected: "bad_request:" },
      { argv: ["run", "Open Settings", "--lang", "ko", "--cloud"], expected: "unsupported_option:" },
      { argv: ["scrape", "app://settings", "--lang", "ko", "--cloud"], expected: "unsupported_option:" },
      { argv: ["crawl", "app://settings", "--lang", "ko", "--cloud"], expected: "unsupported_option:" },
      { argv: ["interact", "app://settings", "--direct", '{"type":"state"}', "--lang", "ko", "--cloud"], expected: "unsupported_option:" },
      { argv: ["devices", "--lang", "ko"], expected: "unsupported_option:" },
      { argv: ["browser", "--lang", "ko"], expected: "unsupported_option:" },
    ];

    for (const { argv, expected } of cases) {
      const res = await runCli(argv, { env: { LUSOR_API_KEY: undefined } });
      expect(res.exitCode).toBe(2);
      const parsed = JSON.parse(res.stdout) as { success: boolean; error: string };
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain(expected);
    }
  });

  test("CLI strips --lang before forwarding local interact to lusor-local", async () => {
    const dir = makeTempDir("lusor-lang-local-");
    const artifacts = join(dir, "artifacts");

    for (const langArgs of [["--lang", "ko"], ["--lang=ko-KR"], ["--lang", "en-US"]]) {
      const res = await runCli([
        "interact",
        "--id",
        FAKE_LOCAL_ID,
        "--artifacts",
        artifacts,
        ...langArgs,
        "--direct",
        '{"type":"state"}',
      ]);
      expect(res.exitCode).toBe(2);
      const parsed = JSON.parse(res.stdout) as { success: boolean; error: string };
      expect(parsed.success).toBe(false);
      expect(parsed.error).toContain("not_found:");
    }
  });
});

describe("lusor skills list and install", () => {
  test("lists skills across catalog, repo, and flat layouts with --lang and --group", async () => {
    const catalog = createCatalogFixture();
    const resKo = await runCli(["skills", "list", "--lang", "ko-KR", "--source", catalog, "--json"]);
    expect(resKo.exitCode).toBe(0);
    const bodyKo = JSON.parse(resKo.stdout) as {
      ok: boolean;
      lang: string;
      count: number;
      skills: Array<{
        name: string;
        group: string;
        description: string;
        language: string;
        fallback: boolean;
        references: string[];
      }>;
    };
    expect(bodyKo.ok).toBe(true);
    expect(bodyKo.lang).toBe("ko");
    expect(bodyKo.count).toBe(4);

    const airbnb = bodyKo.skills.find((s) => s.name === "airbnb");
    expect(airbnb).toMatchObject({
      group: "apps",
      description: "Airbnb에서 숙소를 검색합니다.",
      language: "ko",
      fallback: false,
      references: ["en-only.md", "guide.ko.md"],
    });

    const weather = bodyKo.skills.find((s) => s.name === "weather");
    expect(weather).toMatchObject({
      group: "apps",
      description: "Check local forecasts.",
      language: "en",
      fallback: true,
    });

    const resKits = await runCli(["skills", "list", "--group", "kits", "--source", catalog]);
    expect(resKits.exitCode).toBe(0);
    const bodyKits = JSON.parse(resKits.stdout) as { count: number; skills: Array<{ name: string }> };
    expect(bodyKits.count).toBe(1);
    expect(bodyKits.skills[0]?.name).toBe("mobile-qa");

    const repoDir = createRepoLayoutFixture();
    const resRepo = await runCli(["skills", "list", "--source", repoDir]);
    expect(resRepo.exitCode).toBe(0);
    const bodyRepo = JSON.parse(resRepo.stdout) as { skills: Array<{ name: string; group: string }> };
    expect(bodyRepo.skills.map((s) => `${s.group}/${s.name}`)).toEqual([
      "apps/settings",
      "core/lusor",
      "kits/price-check",
    ]);

    const flatDir = createFlatLayoutFixture();
    const resFlat = await runCli(["skills", "list", "--source", flatDir]);
    expect(resFlat.exitCode).toBe(0);
    const bodyFlat = JSON.parse(resFlat.stdout) as { skills: Array<{ name: string }> };
    expect(bodyFlat.skills.map((s) => s.name)).toEqual(["calendar"]);
  });

  test("installs single-language en and ko cleanly, preserves assets/scripts/exec bit, and switches en -> ko -> en", async () => {
    const catalog = createCatalogFixture();
    const target = makeTempDir("lusor-skills-target-");

    const enRes = await runCli([
      "skills",
      "install",
      "--lang",
      "en",
      "--source",
      catalog,
      "--target",
      target,
      "--json",
    ]);
    expect(enRes.exitCode).toBe(0);
    const enBody = JSON.parse(enRes.stdout) as {
      ok: boolean;
      lang: string;
      count: number;
      installed: Array<{ name: string; language: string; fallback: boolean; files: string[]; removed: string[] }>;
    };
    expect(enBody.ok).toBe(true);
    expect(enBody.lang).toBe("en");
    expect(enBody.count).toBe(4);

    expect(readFileSync(join(target, "airbnb/SKILL.md"), "utf8")).toContain("Search stays in Airbnb.");
    expect(existsSync(join(target, "airbnb/SKILL.ko.md"))).toBe(false);
    expect(existsSync(join(target, "airbnb/references/guide.md"))).toBe(true);
    expect(existsSync(join(target, "airbnb/references/guide.ko.md"))).toBe(false);
    expect(existsSync(join(target, "airbnb/references/en-only.md"))).toBe(true);
    expect(existsSync(join(target, "airbnb/verification.json"))).toBe(true);
    expect(statSync(join(target, "airbnb/scripts/helper.sh")).mode & 0o111).toBeGreaterThan(0);

    expect(existsSync(join(target, "mobile-qa/run.ts"))).toBe(true);
    expect(existsSync(join(target, "mobile-qa/output.schema.json"))).toBe(true);
    expect(existsSync(join(target, "mobile-qa/sample-output.json"))).toBe(true);

    writeFileSync(join(target, "airbnb/SKILL.ko.md"), "stale\n", "utf8");

    const koRes = await runCli([
      "skills",
      "install",
      "--lang",
      "ko",
      "--source",
      catalog,
      "--target",
      target,
      "--json",
    ]);
    expect(koRes.exitCode).toBe(0);
    const koBody = JSON.parse(koRes.stdout) as {
      ok: boolean;
      lang: string;
      installed: Array<{ name: string; language: string; fallback: boolean; files: string[]; removed: string[] }>;
    };
    expect(koBody.ok).toBe(true);
    expect(koBody.lang).toBe("ko");

    const koAirbnb = koBody.installed.find((s) => s.name === "airbnb");
    expect(koAirbnb).toMatchObject({
      language: "ko",
      fallback: false,
      removed: ["references/guide.md", "SKILL.ko.md"],
    });
    expect(readFileSync(join(target, "airbnb/SKILL.md"), "utf8")).toContain("Airbnb에서 숙소를 검색합니다.");
    expect(existsSync(join(target, "airbnb/SKILL.ko.md"))).toBe(false);
    expect(existsSync(join(target, "airbnb/references/guide.ko.md"))).toBe(true);
    expect(existsSync(join(target, "airbnb/references/guide.md"))).toBe(false);
    expect(existsSync(join(target, "airbnb/references/en-only.md"))).toBe(true);
    expect(existsSync(join(target, "airbnb/verification.json"))).toBe(true);
    expect(statSync(join(target, "airbnb/scripts/helper.sh")).mode & 0o111).toBeGreaterThan(0);

    const koWeather = koBody.installed.find((s) => s.name === "weather");
    expect(koWeather).toMatchObject({ language: "en", fallback: true });
    expect(readFileSync(join(target, "weather/SKILL.md"), "utf8")).toContain("English only skill.");

    expect(readFileSync(join(target, "mobile-qa/SKILL.md"), "utf8")).toContain("결제 QA 스모크 테스트");
    expect(existsSync(join(target, "mobile-qa/SKILL.ko.md"))).toBe(false);
    expect(existsSync(join(target, "mobile-qa/run.ts"))).toBe(true);

    const backEnRes = await runCli([
      "skills",
      "install",
      "--lang",
      "en",
      "--source",
      catalog,
      "--target",
      target,
    ]);
    expect(backEnRes.exitCode).toBe(0);
    const backEnBody = JSON.parse(backEnRes.stdout) as {
      installed: Array<{ name: string; removed: string[] }>;
    };
    const backAirbnb = backEnBody.installed.find((s) => s.name === "airbnb");
    expect(backAirbnb?.removed).toEqual(["references/guide.ko.md"]);
    expect(readFileSync(join(target, "airbnb/SKILL.md"), "utf8")).toContain("Search stays in Airbnb.");
    expect(existsSync(join(target, "airbnb/references/guide.md"))).toBe(true);
    expect(existsSync(join(target, "airbnb/references/guide.ko.md"))).toBe(false);
    expect(existsSync(join(target, "airbnb/references/en-only.md"))).toBe(true);
  });

  test("supports --dry-run without writing any files or directories", async () => {
    const catalog = createCatalogFixture();
    const base = makeTempDir("lusor-skills-dryrun-");
    const target = join(base, "nonexistent-target");

    const res = await runCli([
      "skills",
      "install",
      "--lang",
      "ko",
      "--skill",
      "airbnb",
      "--source",
      catalog,
      "--target",
      target,
      "--dry-run",
    ]);
    expect(res.exitCode).toBe(0);
    expect(existsSync(target)).toBe(false);
    const body = JSON.parse(res.stdout) as {
      dryRun: boolean;
      count: number;
      installed: Array<{ name: string; files: string[] }>;
    };
    expect(body.dryRun).toBe(true);
    expect(body.count).toBe(1);
    expect(body.installed[0]?.files).toContain("SKILL.md");
    expect(body.installed[0]?.files).toContain("references/guide.ko.md");
    expect(body.installed[0]?.files).not.toContain("references/guide.md");
  });

  test("resolves agent and scope target directories accurately", () => {
    const homeDir = "/fake/home";
    const cwd = "/fake/project";
    expect(resolveSkillsTargetDir({ agent: "claude", scope: "user", homeDir, cwd })).toBe("/fake/home/.claude/skills");
    expect(resolveSkillsTargetDir({ agent: "claude", scope: "project", homeDir, cwd })).toBe("/fake/project/.claude/skills");
    expect(resolveSkillsTargetDir({ agent: "cursor", scope: "user", homeDir, cwd })).toBe("/fake/home/.cursor/skills");
    expect(resolveSkillsTargetDir({ agent: "codex", scope: "project", homeDir, cwd })).toBe("/fake/project/.codex/skills");
    expect(resolveSkillsTargetDir({ agent: "pi", scope: "user", homeDir, cwd })).toBe("/fake/home/.pi/agent/skills");
    expect(resolveSkillsTargetDir({ agent: "pi", scope: "project", homeDir, cwd })).toBe("/fake/project/.pi/skills");
    expect(resolveSkillsTargetDir({ agent: "agents", scope: "user", homeDir, cwd })).toBe("/fake/home/.agents/skills");
    expect(resolveSkillsTargetDir({ agent: "agents", scope: "project", homeDir, cwd })).toBe("/fake/project/.agents/skills");
  });

  test("installs via --agent and --scope into fake home/cwd and rejects --target + --agent", async () => {
    const catalog = createCatalogFixture();
    const fakeHome = makeTempDir("lusor-skills-home-");
    const fakeCwd = makeTempDir("lusor-skills-cwd-");

    const code = await runSkillsCommand(
      ["install", "--lang", "ko", "--skill", "phone-setup", "--agent", "pi", "--scope", "user", "--source", catalog],
      { homeDir: fakeHome, cwd: fakeCwd },
    );
    expect(code).toBe(0);
    expect(existsSync(join(fakeHome, ".pi/agent/skills/phone-setup/SKILL.md"))).toBe(true);

    const conflictRes = await runCli([
      "skills",
      "install",
      "--source",
      catalog,
      "--target",
      fakeCwd,
      "--agent",
      "claude",
    ]);
    expect(conflictRes.exitCode).toBe(2);
    expect(JSON.parse(conflictRes.stdout).error).toContain("bad_request:");
  });

  test("refuses symlinks in source and target and refuses invalid skill names", async () => {
    const catalog = createCatalogFixture();
    const target = makeTempDir("lusor-skills-symlink-target-");
    const secretFile = join(makeTempDir("lusor-skills-secret-"), "secret.txt");
    writeFileSync(secretFile, "secret\n", "utf8");

    mkdirSync(join(target, "airbnb"), { recursive: true });
    symlinkSync(secretFile, join(target, "airbnb/SKILL.md"));
    const targetLinkRes = await runCli([
      "skills",
      "install",
      "--lang",
      "ko",
      "--skill",
      "airbnb",
      "--source",
      catalog,
      "--target",
      target,
    ]);
    expect(targetLinkRes.exitCode).toBe(2);
    expect(JSON.parse(targetLinkRes.stdout).error).toContain("unsafe_path:");
    expect(readFileSync(secretFile, "utf8")).toBe("secret\n");

    symlinkSync(secretFile, join(catalog, "skills/apps/weather/leak.txt"));
    const freshTarget = makeTempDir("lusor-skills-fresh-target-");
    const sourceLinkRes = await runCli([
      "skills",
      "install",
      "--source",
      catalog,
      "--target",
      freshTarget,
    ]);
    expect(sourceLinkRes.exitCode).toBe(2);
    expect(JSON.parse(sourceLinkRes.stdout).error).toContain("unsafe_path:");

    const badNameRes = await runCli([
      "skills",
      "install",
      "--skill",
      "../escape",
      "--source",
      createFlatLayoutFixture(),
      "--target",
      freshTarget,
    ]);
    expect(badNameRes.exitCode).toBe(2);
    expect(JSON.parse(badNameRes.stdout).error).toContain("bad_request:");
  });

  test("downloads and extracts archive from loopback LUSOR_SKILLS_SOURCE_URL and refuses unsafe archives/URLs", async () => {
    expect(() => validateSkillsSourceUrl("http://example.com/skills.tar.gz")).toThrow(SkillsRefusal);
    expect(() => validateSkillsSourceUrl("https://user:pass@example.com/skills.tar.gz")).toThrow(SkillsRefusal);
    expect(validateSkillsSourceUrl("https://codeload.github.com/lusor-ai/skills/tar.gz/refs/heads/main").protocol).toBe("https:");
    expect(validateSkillsSourceUrl("http://127.0.0.1:8080/skills.tar.gz").protocol).toBe("http:");

    const goodTar = buildTarGz([
      { name: "skills-main/", typeflag: "5" },
      { name: "skills-main/skills/", typeflag: "5" },
      { name: "skills-main/skills/core/", typeflag: "5" },
      { name: "skills-main/skills/core/phone-setup/", typeflag: "5" },
      {
        name: "skills-main/skills/core/phone-setup/SKILL.md",
        content: "---\nname: phone-setup\ndescription: English setup.\n---\n# Setup\n",
      },
      {
        name: "skills-main/skills/core/phone-setup/SKILL.ko.md",
        content: "---\nname: phone-setup\ndescription: 한국어 설정.\n---\n# 설정\n",
      },
      {
        name: "skills-main/skills/core/phone-setup/run.sh",
        mode: 0o755,
        content: "#!/usr/bin/env bash\necho hi\n",
      },
    ]);

    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        return new Response(goodTar, { headers: { "content-type": "application/gzip" } });
      },
    });

    try {
      const target = makeTempDir("lusor-skills-dl-target-");
      const res = await runCli(["skills", "install", "--lang", "ko", "--target", target], {
        env: { LUSOR_SKILLS_SOURCE_URL: `http://127.0.0.1:${server.port}/skills.tar.gz` },
      });
      expect(res.exitCode).toBe(0);
      expect(readFileSync(join(target, "phone-setup/SKILL.md"), "utf8")).toContain("한국어 설정.");
      expect(existsSync(join(target, "phone-setup/SKILL.ko.md"))).toBe(false);
      expect(statSync(join(target, "phone-setup/run.sh")).mode & 0o111).toBeGreaterThan(0);
    } finally {
      server.stop(true);
    }

    const unsafeCases: RawTarItem[][] = [
      [{ name: "skills-main/../escape.txt", content: "bad" }],
      [{ name: "/etc/passwd", content: "bad" }],
      [{ name: "skills-main/link", typeflag: "2" }],
    ];
    for (const items of unsafeCases) {
      const out = makeTempDir("lusor-skills-unsafe-tar-");
      const badTar = buildTarGz(items);
      expect(() => extractTarGzSafely(badTar, out)).toThrow(SkillsRefusal);
    }
  });

  test("refuses ancestor symlinks in --target and --agent paths with zero writes outside", async () => {
    const catalog = createCatalogFixture();
    const outside = makeTempDir("lusor-skills-outside-");
    mkdirSync(join(outside, "existing-sub"), { recursive: true });

    const wrapper = makeTempDir("lusor-skills-wrapper-");
    const symlinkParent = join(wrapper, "symlink-parent");
    symlinkSync(outside, symlinkParent);

    for (const targetPath of [
      join(symlinkParent, "existing-sub"),
      join(symlinkParent, "new-sub"),
    ]) {
      const res = await runCli([
        "skills",
        "install",
        "--lang",
        "ko",
        "--skill",
        "phone-setup",
        "--source",
        catalog,
        "--target",
        targetPath,
      ]);
      expect(res.exitCode).toBe(2);
      expect(JSON.parse(res.stdout).error).toContain("unsafe_path:");
    }
    expect(existsSync(join(outside, "existing-sub/phone-setup"))).toBe(false);
    expect(existsSync(join(outside, "new-sub"))).toBe(false);

    const fakeHome = makeTempDir("lusor-skills-agent-home-");
    symlinkSync(outside, join(fakeHome, ".pi"));
    const homeCode = await runSkillsCommand(
      ["install", "--lang", "ko", "--skill", "phone-setup", "--agent", "pi", "--scope", "user", "--source", catalog],
      { homeDir: fakeHome, cwd: makeTempDir("lusor-skills-agent-cwd-") },
    );
    expect(homeCode).toBe(2);
    expect(existsSync(join(outside, "agent/skills/phone-setup"))).toBe(false);

    const fakeCwd = makeTempDir("lusor-skills-project-cwd-");
    symlinkSync(outside, join(fakeCwd, ".claude"));
    const cwdCode = await runSkillsCommand(
      ["install", "--lang", "en", "--skill", "phone-setup", "--agent", "claude", "--scope", "project", "--source", catalog],
      { homeDir: makeTempDir("lusor-skills-project-home-"), cwd: fakeCwd },
    );
    expect(cwdCode).toBe(2);
    expect(existsSync(join(outside, "skills/phone-setup"))).toBe(false);
  });

  test("atomically replaces existing hard-linked destination files without mutating outside target", async () => {
    const catalog = createCatalogFixture();
    const target = makeTempDir("lusor-skills-hardlink-target-");
    const outsideDir = makeTempDir("lusor-skills-hardlink-outside-");
    const outsideFile = join(outsideDir, "precious.txt");
    writeFileSync(outsideFile, "original outside content\n", "utf8");

    mkdirSync(join(target, "airbnb"), { recursive: true });
    const destSkillMd = join(target, "airbnb/SKILL.md");
    linkSync(outsideFile, destSkillMd);
    const originalInode = statSync(outsideFile).ino;
    expect(statSync(destSkillMd).ino).toBe(originalInode);

    const res = await runCli([
      "skills",
      "install",
      "--lang",
      "ko",
      "--skill",
      "airbnb",
      "--source",
      catalog,
      "--target",
      target,
    ]);
    expect(res.exitCode).toBe(0);
    expect(readFileSync(destSkillMd, "utf8")).toContain("Airbnb에서 숙소를 검색합니다.");
    expect(readFileSync(outsideFile, "utf8")).toBe("original outside content\n");
    expect(statSync(outsideFile).ino).toBe(originalInode);
    expect(statSync(destSkillMd).ino).not.toBe(originalInode);
  });

  test("selects English references when --lang ko falls back to English SKILL.md", async () => {
    const root = makeTempDir("lusor-skills-fallback-refs-");
    writeFile(
      join(root, "skills/apps/forecast/SKILL.md"),
      `---
name: forecast
description: Check weather forecast.
platform: [android]
---

# Forecast

See [references/guide.md](references/guide.md).
`,
    );
    writeFile(join(root, "skills/apps/forecast/references/guide.md"), "# English forecast guide\n");
    writeFile(join(root, "skills/apps/forecast/references/guide.ko.md"), "# 한국어 날씨 가이드\n");

    const listRes = await runCli(["skills", "list", "--lang", "ko", "--source", root, "--json"]);
    expect(listRes.exitCode).toBe(0);
    const listBody = JSON.parse(listRes.stdout) as {
      skills: Array<{ name: string; language: string; fallback: boolean; references: string[] }>;
    };
    expect(listBody.skills).toHaveLength(1);
    expect(listBody.skills[0]).toMatchObject({
      name: "forecast",
      language: "en",
      fallback: true,
      references: ["guide.md"],
    });

    const target = makeTempDir("lusor-skills-fallback-target-");
    writeFile(join(target, "forecast/references/guide.ko.md"), "stale ko ref\n");

    const installRes = await runCli([
      "skills",
      "install",
      "--lang",
      "ko",
      "--source",
      root,
      "--target",
      target,
      "--json",
    ]);
    expect(installRes.exitCode).toBe(0);
    const installBody = JSON.parse(installRes.stdout) as {
      installed: Array<{ name: string; language: string; fallback: boolean; files: string[]; removed: string[] }>;
    };
    expect(installBody.installed[0]).toMatchObject({
      name: "forecast",
      language: "en",
      fallback: true,
      files: ["references/guide.md", "SKILL.md"],
      removed: ["references/guide.ko.md"],
    });
    expect(existsSync(join(target, "forecast/references/guide.md"))).toBe(true);
    expect(existsSync(join(target, "forecast/references/guide.ko.md"))).toBe(false);
  });

  test("validates redirects before following, bounds streaming downloads, and sanitizes URLs", async () => {
    expect(
      sanitizeUrlForDisplay("https://user:pass@example.com:8443/skills/archive.tar.gz?sig=secret-token#frag"),
    ).toBe("https://example.com:8443/skills/archive.tar.gz");
    expect(sanitizeUrlForDisplay("http://127.0.0.1:8080/skills.tar.gz?sig=secret-token")).toBe(
      "http://127.0.0.1:8080/skills.tar.gz",
    );
    expect(sanitizeUrlForDisplay("not-a-valid-url")).toBe("<invalid-url>");
    expect(sanitizeUrlForDisplay("file:///etc/passwd")).toBe("<invalid-url>");

    const goodTar = buildTarGz([
      { name: "skills-main/", typeflag: "5" },
      { name: "skills-main/skills/", typeflag: "5" },
      { name: "skills-main/skills/core/", typeflag: "5" },
      { name: "skills-main/skills/core/phone-setup/", typeflag: "5" },
      {
        name: "skills-main/skills/core/phone-setup/SKILL.md",
        content: "---\nname: phone-setup\ndescription: English setup.\n---\n# Setup\n",
      },
    ]);

    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(req) {
        const pathname = new URL(req.url).pathname;
        if (pathname === "/redirect-insecure") {
          return new Response(null, {
            status: 302,
            headers: { location: "http://example.com/evil.tar.gz?token=leaked-redirect" },
          });
        }
        if (pathname === "/redirect-ok") {
          return new Response(null, {
            status: 302,
            headers: { location: "/archive.tar.gz?hop=secret-hop" },
          });
        }
        if (pathname === "/redirect-loop") {
          return new Response(null, {
            status: 302,
            headers: { location: "/redirect-loop?step=next" },
          });
        }
        if (pathname === "/archive.tar.gz") {
          return new Response(goodTar, { headers: { "content-type": "application/gzip" } });
        }
        if (pathname === "/fail.tar.gz") {
          return new Response("boom", { status: 500 });
        }
        if (pathname === "/content-length-big.tar.gz") {
          return new Response("tiny", {
            status: 200,
            headers: {
              "content-type": "application/gzip",
              "content-length": "99999999",
            },
          });
        }
        if (pathname === "/stream-big.tar.gz") {
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              for (let i = 0; i < 8; i += 1) {
                controller.enqueue(new Uint8Array(256));
              }
              controller.close();
            },
          });
          return new Response(stream, { headers: { "content-type": "application/gzip" } });
        }
        if (pathname === "/slow-body.tar.gz") {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array(16));
              timer = setTimeout(() => {
                controller.close();
              }, 5_000);
            },
            cancel() {
              if (timer) clearTimeout(timer);
            },
          });
          return new Response(stream, { headers: { "content-type": "application/gzip" } });
        }
        return new Response("not found", { status: 404 });
      },
    });

    const captureRun = async (
      argv: string[],
      overrides: Parameters<typeof runSkillsCommand>[1],
    ): Promise<{ exitCode: number; stdout: string }> => {
      let stdout = "";
      const originalWrite = process.stdout.write.bind(process.stdout);
      process.stdout.write = ((chunk: string | Uint8Array) => {
        stdout += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
        return true;
      }) as typeof process.stdout.write;
      try {
        const exitCode = await runSkillsCommand(argv, overrides);
        return { exitCode, stdout };
      } finally {
        process.stdout.write = originalWrite;
      }
    };

    try {
      const base = `http://127.0.0.1:${server.port}`;

      const seenUrls: string[] = [];
      const trackingFetch = (async (input, init) => {
        const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        seenUrls.push(urlStr);
        return await fetch(input, init);
      }) as typeof fetch;

      const insecureRes = await captureRun(["list"], {
        env: { LUSOR_SKILLS_SOURCE_URL: `${base}/redirect-insecure?sig=secret-token` },
        fetchImpl: trackingFetch,
      });
      expect(insecureRes.exitCode).toBe(2);
      expect(seenUrls).toEqual([`${base}/redirect-insecure?sig=secret-token`]);
      expect(seenUrls.some((u) => u.includes("example.com"))).toBe(false);
      expect(insecureRes.stdout).toContain("bad_request:");
      expect(insecureRes.stdout).not.toContain("secret-token");
      expect(insecureRes.stdout).not.toContain("leaked-redirect");

      const okTarget = makeTempDir("lusor-skills-redir-ok-");
      const okInstallRes = await runCli(["skills", "install", "--lang", "en", "--target", okTarget], {
        env: { LUSOR_SKILLS_SOURCE_URL: `${base}/redirect-ok?sig=secret-token` },
      });
      expect(okInstallRes.exitCode).toBe(0);
      const okInstallBody = JSON.parse(okInstallRes.stdout) as { ok: boolean; source: string };
      expect(okInstallBody.ok).toBe(true);
      expect(okInstallBody.source).toBe(`${base}/redirect-ok`);
      expect(okInstallRes.stdout).not.toContain("secret-token");
      expect(okInstallRes.stdout).not.toContain("secret-hop");
      expect(existsSync(join(okTarget, "phone-setup/SKILL.md"))).toBe(true);

      const okListRes = await runCli(["skills", "list"], {
        env: { LUSOR_SKILLS_SOURCE_URL: `${base}/archive.tar.gz?sig=secret-token` },
      });
      expect(okListRes.exitCode).toBe(0);
      expect(JSON.parse(okListRes.stdout).source).toBe(`${base}/archive.tar.gz`);
      expect(okListRes.stdout).not.toContain("secret-token");

      const loopRes = await runCli(["skills", "list"], {
        env: { LUSOR_SKILLS_SOURCE_URL: `${base}/redirect-loop?sig=secret-token` },
      });
      expect(loopRes.exitCode).toBe(2);
      expect(JSON.parse(loopRes.stdout).error).toContain("too many redirects");
      expect(loopRes.stdout).not.toContain("secret-token");

      const failRes = await runCli(["skills", "list"], {
        env: { LUSOR_SKILLS_SOURCE_URL: `${base}/fail.tar.gz?sig=secret-token` },
      });
      expect(failRes.exitCode).toBe(1);
      expect(failRes.stdout).toContain(`${base}/fail.tar.gz`);
      expect(failRes.stdout).not.toContain("secret-token");

      const clBigRes = await captureRun(["list"], {
        env: { LUSOR_SKILLS_SOURCE_URL: `${base}/content-length-big.tar.gz?sig=secret-token` },
        maxArchiveBytes: 512,
      });
      expect(clBigRes.exitCode).toBe(2);
      expect(JSON.parse(clBigRes.stdout).error).toContain("unsafe_archive:");
      expect(clBigRes.stdout).not.toContain("secret-token");

      const bigRes = await captureRun(["list"], {
        env: { LUSOR_SKILLS_SOURCE_URL: `${base}/stream-big.tar.gz?sig=secret-token` },
        maxArchiveBytes: 512,
      });
      expect(bigRes.exitCode).toBe(2);
      expect(JSON.parse(bigRes.stdout).error).toContain("unsafe_archive:");
      expect(bigRes.stdout).not.toContain("secret-token");

      const slowRes = await captureRun(["list"], {
        env: { LUSOR_SKILLS_SOURCE_URL: `${base}/slow-body.tar.gz?sig=secret-token` },
        downloadTimeoutMs: 150,
      });
      expect(slowRes.exitCode).toBe(1);
      expect(JSON.parse(slowRes.stdout).error).toContain("download_failed:");
      expect(slowRes.stdout).toContain(`${base}/slow-body.tar.gz`);
      expect(slowRes.stdout).not.toContain("secret-token");
    } finally {
      server.stop(true);
    }
  });
});

const REPO_ROOT = resolve(CLI_DIR, "../..");

function writeValidSkill(
  skillDir: string,
  name: string,
  options: {
    platform?: string;
    body?: string;
    references?: Record<string, string>;
    verification?: unknown;
  } = {},
): void {
  const platformLine = options.platform === undefined ? "platform: android\n" : `platform: ${options.platform}\n`;
  const refEntries = Object.entries(options.references ?? {});
  const refLinks = refEntries.map(([file]) => `- See [references/${file}](references/${file}).`).join("\n");
  writeFile(
    join(skillDir, "SKILL.md"),
    `---
name: ${name}
description: Validate ${name} on a phone.
${platformLine}---

# ${name}

Follow the on-screen labels.
${refLinks ? `\n${refLinks}\n` : ""}${options.body ?? ""}`,
  );
  for (const [file, content] of refEntries) {
    writeFile(join(skillDir, "references", file), content);
  }
  if (options.verification !== undefined) {
    writeFile(join(skillDir, "verification.json"), `${JSON.stringify(options.verification, null, 2)}\n`);
  }
}

describe("lusor skills validate", () => {
  test("validates a well-formed skill and a direct SKILL.md path", async () => {
    const root = makeTempDir("lusor-skills-validate-ok-");
    const skillDir = join(root, "demo-app");
    writeValidSkill(skillDir, "demo-app", {
      platform: "[android, ios]",
      verification: {
        runs: [
          {
            date: "2026-12-27",
            result: "pass",
            task: "Open the app and read the home screen",
            platform: "android",
          },
        ],
      },
    });

    const dirRes = await runCli(["skills", "validate", skillDir, "--json"]);
    expect(dirRes.exitCode).toBe(0);
    const dirBody = JSON.parse(dirRes.stdout) as {
      ok: boolean;
      action: string;
      count: number;
      valid: number;
      invalid: number;
      results: Array<{ path: string; name: string; valid: boolean; errors: string[]; warnings: string[] }>;
    };
    expect(dirBody).toMatchObject({
      ok: true,
      action: "validate",
      count: 1,
      valid: 1,
      invalid: 0,
    });
    expect(dirBody.results[0]).toMatchObject({
      path: resolve(skillDir),
      name: "demo-app",
      valid: true,
      errors: [],
      warnings: [],
    });

    const fileRes = await runCli(["skills", "validate", join(skillDir, "SKILL.md")]);
    expect(fileRes.exitCode).toBe(0);
    expect(JSON.parse(fileRes.stdout).results[0].path).toBe(resolve(skillDir));
  });

  test("discovers skill subdirectories in a parent folder and skips README.md", async () => {
    const parent = makeTempDir("lusor-skills-validate-parent-");
    writeFile(join(parent, "README.md"), "# Not a skill\n");
    writeFile(join(parent, "notes.txt"), "ignore me\n");
    writeValidSkill(join(parent, "alpha-app"), "alpha-app");
    writeValidSkill(join(parent, "beta-app"), "beta-app");

    const res = await runCli(["skills", "validate", parent, "--json"]);
    expect(res.exitCode).toBe(0);
    const body = JSON.parse(res.stdout) as { count: number; results: Array<{ name: string }> };
    expect(body.count).toBe(2);
    expect(body.results.map((r) => r.name)).toEqual(["alpha-app", "beta-app"]);
  });

  test("refuses a missing path, no paths, and a directory with no skills", async () => {
    const missingRes = await runCli(["skills", "validate", join(makeTempDir("lusor-skills-validate-missing-"), "nope")]);
    expect(missingRes.exitCode).toBe(2);
    expect(JSON.parse(missingRes.stdout).error).toContain("not_found:");

    const noneRes = await runCli(["skills", "validate"]);
    expect(noneRes.exitCode).toBe(2);
    expect(JSON.parse(noneRes.stdout).error).toContain("bad_request:");

    const empty = makeTempDir("lusor-skills-validate-empty-");
    writeFile(join(empty, "README.md"), "# No skills here\n");
    const emptyRes = await runCli(["skills", "validate", empty]);
    expect(emptyRes.exitCode).toBe(2);
    expect(JSON.parse(emptyRes.stdout).error).toContain("not_found:");
  });

  test("reports malformed YAML, name/folder mismatch, and invalid platform", async () => {
    const root = makeTempDir("lusor-skills-validate-fields-");

    writeFile(
      join(root, "yaml-broken/SKILL.md"),
      `---
name: yaml-broken
description: unquoted: colon breaks YAML
---

# Body
`,
    );
    const yamlRes = await runCli(["skills", "validate", join(root, "yaml-broken")]);
    expect(yamlRes.exitCode).toBe(1);
    const yamlBody = JSON.parse(yamlRes.stdout) as { invalid: number; results: Array<{ errors: string[] }> };
    expect(yamlBody.invalid).toBe(1);
    expect(yamlBody.results[0]?.errors.some((e) => e.includes("malformed YAML") || e.includes("description"))).toBe(true);

    writeFile(
      join(root, "folder-name/SKILL.md"),
      `---
name: other-name
description: Name does not match the folder.
platform: android
---

# Body
`,
    );
    const nameRes = await runCli(["skills", "validate", join(root, "folder-name")]);
    expect(nameRes.exitCode).toBe(1);
    expect(JSON.parse(nameRes.stdout).results[0].errors.join("\n")).toContain('does not match the folder name "folder-name"');

    writeFile(
      join(root, "bad-platform/SKILL.md"),
      `---
name: bad-platform
description: Unknown platform value.
platform: [android, web]
---

# Body
`,
    );
    const platformRes = await runCli(["skills", "validate", join(root, "bad-platform")]);
    expect(platformRes.exitCode).toBe(1);
    expect(JSON.parse(platformRes.stdout).results[0].errors.join("\n")).toContain("unknown value");

    writeFile(
      join(root, "dup-platform/SKILL.md"),
      `---
name: dup-platform
description: Duplicate platform values.
platform: [android, android]
---

# Body
`,
    );
    const dupRes = await runCli(["skills", "validate", join(root, "dup-platform")]);
    expect(dupRes.exitCode).toBe(1);
    expect(JSON.parse(dupRes.stdout).results[0].errors.join("\n")).toContain("duplicate value");
  });

  test("reports broken references links, bad references entries, and unlinked warnings", async () => {
    const root = makeTempDir("lusor-skills-validate-refs-");

    writeFile(
      join(root, "broken-link/SKILL.md"),
      `---
name: broken-link
description: Links to a missing reference.
platform: android
---

# Body

See [references/missing.md](references/missing.md).
`,
    );
    const brokenRes = await runCli(["skills", "validate", join(root, "broken-link")]);
    expect(brokenRes.exitCode).toBe(1);
    expect(JSON.parse(brokenRes.stdout).results[0].errors.join("\n")).toContain("missing references/missing.md");

    const nested = join(root, "nested-refs");
    writeValidSkill(nested, "nested-refs", { references: { "ok.md": "# Ok\n" } });
    mkdirSync(join(nested, "references", "subdir"), { recursive: true });
    writeFile(join(nested, "references", "notes.txt"), "not markdown\n");
    const nestedRes = await runCli(["skills", "validate", nested]);
    expect(nestedRes.exitCode).toBe(1);
    const nestedErrors = JSON.parse(nestedRes.stdout).results[0].errors.join("\n") as string;
    expect(nestedErrors).toContain("subdirectory: subdir");
    expect(nestedErrors).toContain("non-markdown file: notes.txt");

    const linked = join(root, "symlink-ref");
    writeValidSkill(linked, "symlink-ref", { references: { "ok.md": "# Ok\n" } });
    const secret = join(makeTempDir("lusor-skills-validate-secret-"), "secret.md");
    writeFileSync(secret, "# secret\n", "utf8");
    symlinkSync(secret, join(linked, "references", "leak.md"));
    const linkRes = await runCli(["skills", "validate", linked]);
    expect(linkRes.exitCode).toBe(1);
    expect(JSON.parse(linkRes.stdout).results[0].errors.join("\n")).toContain("symbolic link at references/leak.md");

    const warnDir = join(root, "unlinked-ref");
    writeValidSkill(warnDir, "unlinked-ref", {
      references: {
        "used.md": "# Used\n",
        "spare.md": "# Spare\n",
      },
    });
    writeFile(
      join(warnDir, "SKILL.md"),
      `---
name: unlinked-ref
description: One reference is unused.
platform: android
---

# Body

See [references/used.md](references/used.md).
`,
    );
    const warnRes = await runCli(["skills", "validate", warnDir]);
    expect(warnRes.exitCode).toBe(0);
    const warnBody = JSON.parse(warnRes.stdout) as {
      ok: boolean;
      results: Array<{ valid: boolean; warnings: string[]; errors: string[] }>;
    };
    expect(warnBody.ok).toBe(true);
    expect(warnBody.results[0]?.valid).toBe(true);
    expect(warnBody.results[0]?.errors).toEqual([]);
    expect(warnBody.results[0]?.warnings.some((w) => w.includes("references/spare.md"))).toBe(true);
  });

  test("flags em dashes, en dashes and double hyphens in prose", async () => {
    const root = makeTempDir("lusor-skills-validate-dashes-");

    writeFile(
      join(root, "em-dash/SKILL.md"),
      `---
name: em-dash
description: Has a banned em dash in the body.
platform: android
---

# Body

Wait here${"\u2014"}then tap Next.
`,
    );
    const emRes = await runCli(["skills", "validate", join(root, "em-dash")]);
    expect(emRes.exitCode).toBe(1);
    expect(JSON.parse(emRes.stdout).results[0].errors.join("\n")).toContain("em dash (U+2014)");

    writeFile(
      join(root, "en-dash/SKILL.md"),
      `---
name: en-dash
description: Has a banned en dash in the body.
platform: android
---

# Body

Pages 1${"\u2013"}3 are behind a sheet.
`,
    );
    const enRes = await runCli(["skills", "validate", join(root, "en-dash")]);
    expect(enRes.exitCode).toBe(1);
    expect(JSON.parse(enRes.stdout).results[0].errors.join("\n")).toContain("en dash (U+2013)");

    writeFile(
      join(root, "double-hyphen/SKILL.md"),
      `---
name: double-hyphen
description: Has a banned prose double hyphen in the body.
platform: android
---

# Body

The range is 1--10 on the slider.
`,
    );
    const ddRes = await runCli(["skills", "validate", join(root, "double-hyphen")]);
    expect(ddRes.exitCode).toBe(1);
    expect(JSON.parse(ddRes.stdout).results[0].errors.join("\n")).toContain("double hyphen");
  });

  test("flags dashes in front matter, flags, code, tables and references, but not front matter delimiters", async () => {
    const root = makeTempDir("lusor-skills-validate-dashes-anywhere-");
    const skill = join(root, "dash-anywhere");
    writeFile(
      join(skill, "SKILL.md"),
      `---
name: dash-anywhere
description: Opens the 1--10 slider.
platform: android
---

# Body

Pass --lang en here.
Inline \`--max-screens\` is code.

\`\`\`
wait here${"\u2014"}ok
pages 1${"\u2013"}3
\`\`\`

| A | B |
| --- | --- |

---

See [references/flags.md](references/flags.md).
`,
    );
    writeFile(join(skill, "references/flags.md"), "# Flags\n\n```\nuse --target\n```\n");
    const res = await runCli(["skills", "validate", skill]);
    expect(res.exitCode).toBe(1);
    const errors = JSON.parse(res.stdout).results[0].errors as string[];
    const found = errors.map((error) => error.replace(/ contains an? (em dash|en dash|double hyphen).*/, " $1"));
    expect(found).toEqual([
      "SKILL.md:3 double hyphen",
      "SKILL.md:9 double hyphen",
      "SKILL.md:10 double hyphen",
      "SKILL.md:13 em dash",
      "SKILL.md:14 en dash",
      "SKILL.md:18 double hyphen",
      "SKILL.md:20 double hyphen",
      "references/flags.md:4 double hyphen",
    ]);
  });

  test("requires refusal headings to say unless explicitly asked", async () => {
    const root = makeTempDir("lusor-skills-validate-refusal-");
    const bad = join(root, "bad-refusal");
    writeValidSkill(bad, "bad-refusal", {
      body: "# Body\n\n## Do not buy\n\n### DO NOT BOOK a room\n\n## Do not order without asking\n\n## Do not ride\n",
    });
    const badRes = await runCli(["skills", "validate", bad]);
    expect(badRes.exitCode).toBe(1);
    const errors = JSON.parse(badRes.stdout).results[0].errors as string[];
    expect(errors).toHaveLength(4);
    for (const error of errors) expect(error).toContain('refusal heading must include "unless explicitly asked"');

    const good = join(root, "good-refusal");
    writeValidSkill(good, "good-refusal", {
      body: "# Body\n\n## Do not order or book unless explicitly asked\n\nDo not buy anything else.\n\n```\n# do not buy\n```\n",
    });
    const goodRes = await runCli(["skills", "validate", good]);
    expect(goodRes.exitCode).toBe(0);
    expect(JSON.parse(goodRes.stdout).results[0].errors).toEqual([]);
  });

  test("validates verification.json objects and rejects invalid ones", async () => {
    const root = makeTempDir("lusor-skills-validate-verif-");
    const good = join(root, "good-verif");
    writeValidSkill(good, "good-verif", {
      verification: {
        runs: [
          { date: "2026-01-01", result: "fail", task: "Guest home screen", platform: "ios" },
        ],
      },
    });
    const goodRes = await runCli(["skills", "validate", good]);
    expect(goodRes.exitCode).toBe(0);

    const bad = join(root, "bad-verif");
    writeValidSkill(bad, "bad-verif", {
      verification: { runs: [{ date: 12, result: "ok", task: 1, platform: "web" }] },
    });
    const badRes = await runCli(["skills", "validate", bad]);
    expect(badRes.exitCode).toBe(1);
    const badErrors = JSON.parse(badRes.stdout).results[0].errors.join("\n") as string;
    expect(badErrors).toContain("string date");
    expect(badErrors).toContain('result must be "pass" or "fail"');
    expect(badErrors).toContain("string task");
    expect(badErrors).toContain('platform must be "android" or "ios"');

    const brokenJson = join(root, "broken-json");
    writeValidSkill(brokenJson, "broken-json");
    writeFile(join(brokenJson, "verification.json"), "{ not json ");
    const jsonRes = await runCli(["skills", "validate", brokenJson]);
    expect(jsonRes.exitCode).toBe(1);
    expect(JSON.parse(jsonRes.stdout).results[0].errors.join("\n")).toContain("not valid JSON");
  });

  test("validates a real verified skill from skills/ with no errors", async () => {
    const instagram = join(REPO_ROOT, "skills/instagram");
    const res = await runCli(["skills", "validate", instagram, "--json"]);
    expect(res.exitCode).toBe(0);
    const body = JSON.parse(res.stdout) as {
      ok: boolean;
      invalid: number;
      results: Array<{ name: string; valid: boolean; errors: string[] }>;
    };
    expect(body.ok).toBe(true);
    expect(body.invalid).toBe(0);
    expect(body.results[0]).toMatchObject({ name: "instagram", valid: true, errors: [] });

    const catalog = await runCli(["skills", "validate", join(REPO_ROOT, "skills"), "--json"]);
    expect(catalog.exitCode).toBe(0);
    const catalogBody = JSON.parse(catalog.stdout) as { ok: boolean; invalid: number; count: number };
    expect(catalogBody.ok).toBe(true);
    expect(catalogBody.invalid).toBe(0);
    expect(catalogBody.count).toBeGreaterThan(1);
  });

  test("reports an empty SKILL.md body and refuses unsupported validate flags", async () => {
    const emptyBody = join(makeTempDir("lusor-skills-validate-empty-body-"), "empty-body");
    writeFile(
      join(emptyBody, "SKILL.md"),
      `---
name: empty-body
description: Front matter only, no instructions.
platform: android
---
`,
    );
    const bodyRes = await runCli(["skills", "validate", emptyBody]);
    expect(bodyRes.exitCode).toBe(1);
    expect(JSON.parse(bodyRes.stdout).results[0].errors.join("\n")).toContain("markdown instructions after the front matter");

    const flagRes = await runCli(["skills", "validate", emptyBody, "--lang", "en"]);
    expect(flagRes.exitCode).toBe(2);
    expect(JSON.parse(flagRes.stdout).error).toContain("unsupported_option:");
  });

  test("skills validate --help documents the subcommand", async () => {
    const res = await runCli(["skills", "validate", "-h"]);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain("lusor skills validate <path...>");
    expect(res.stdout).not.toContain("\u2014");
    expect(res.stdout).not.toContain("\u2013");
  });
});

