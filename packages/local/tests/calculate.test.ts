import { describe, expect, test } from "bun:test";
import type { DeviceClock } from "@lusor/format";
import { createCalculator } from "../src/calculate.js";

const clock: DeviceClock = { epoch_ms: Date.UTC(2026, 11, 23), local: "2026-12-23T00:00:00+00:00", tz: "UTC", utc_offset_minutes: 0 };

async function run(code: string) {
  return createCalculator().run(code, clock, Date.now());
}

describe("calculate bracket hint", () => {
  test("a bracket inside a regex literal is not counted", async () => {
    const r = await run(`const parts = "a(b".split(/[(]/); return parts.length +`);
    expect(r.ok).toBe(false);
    expect(r.text).toStartWith("SyntaxError");
    expect(r.text).not.toContain("more '('");
  });

  test("a regex after return or a comma is skipped too", async () => {
    const r = await run(`const f = (s) => s.replace(/[{\\]]/g, ""); return [f("{"), /\\(/.test("(")] +`);
    expect(r.ok).toBe(false);
    expect(r.text).not.toContain("pair them up");
  });

  test("division is not taken for a regex, so real missing brackets are still reported", async () => {
    const r = await run(`const half = (4 + 2) / 2; return Math.max(half, 1`);
    expect(r.ok).toBe(false);
    expect(r.text).toContain("1 more '(' than ')'");
  });
});
