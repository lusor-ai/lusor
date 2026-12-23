import { describe, expect, test } from "bun:test";
import type { DeviceClock } from "@lusor/format";
import { createCalculator } from "../src/calculate.js";

const clock: DeviceClock = { epoch_ms: Date.UTC(2026, 11, 23), local: "2026-12-23T00:00:00+00:00", tz: "UTC", utc_offset_minutes: 0 };

async function run(code: string) {
  return createCalculator().run(code, clock, Date.now());
}

const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("calculate result cut", () => {
  test("a cut never leaves half of an emoji", async () => {
    for (const lead of [3954, 3955]) {
      const r = await run(`return "x".repeat(${lead}) + "😀".repeat(30)`);
      expect(r.ok).toBe(true);
      expect(r.text).toEndWith("(result cut at 4000 characters)");
      expect(r.text.length).toBeLessThanOrEqual(4000);
      expect(loneSurrogate.test(r.text)).toBe(false);
    }
  });

  test("plain text is still cut at the full budget", async () => {
    const r = await run(`return "x".repeat(5000)`);
    expect(r.text.length).toBe(4000);
  });
});
